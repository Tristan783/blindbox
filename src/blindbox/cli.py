"""Interface en ligne de commande BlindBox (Typer + Rich)."""

from __future__ import annotations

import json
from typing import Literal

import httpx
import typer
from rich.console import Console
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn, TaskProgressColumn
from rich.table import Table

from blindbox.core.config import get_settings
from blindbox.db.repository import BlindBoxRepository
from blindbox.pipeline.audio.deezer import DeezerSoundtrackFinder
from blindbox.pipeline.audio.resolver import TrackResolver
from blindbox.pipeline.audio.tmdb_credits import TmdbCreditsFetcher
from blindbox.pipeline.audio.youtube import YouTubeTrackMatcher
from blindbox.pipeline.collectors.tmdb_animation import TmdbAnimatedFilmCollector
from blindbox.pipeline.collectors.wikidata_animation import (
    WikidataAnimatedFilmCollector,
)
from blindbox.pipeline.enrichment.wikipedia_fr import WikipediaFrEnricher
from blindbox.pipeline.scoring.notoriety import compute_category_notoriety

app = typer.Typer(
    name="blindbox",
    help="Pipeline local de préparation et gestion de blind tests (culture FR).",
    no_args_is_help=True,
)
collect_app = typer.Typer(help="Collecter des oeuvres par catégorie.")
enrich_app = typer.Typer(help="Enrichir les oeuvres avec des signaux externes.")
tracks_app = typer.Typer(help="Associer et consulter les pistes audio / liens YouTube.")
app.add_typer(collect_app, name="collect")
app.add_typer(enrich_app, name="enrich")
app.add_typer(tracks_app, name="tracks")

console = Console()

_DIFFICULTY_STYLES = {
    "easy": "green",
    "medium": "yellow",
    "hard": "dark_orange",
    "expert": "red",
}


def _open_repo() -> BlindBoxRepository:
    settings = get_settings()
    repo = BlindBoxRepository(settings.db_path)
    repo.init_db()
    return repo


def _run_enrichment(
    repo: BlindBoxRepository,
    category: str | None,
    limit: int | None,
    force: bool,
) -> tuple[int, int]:
    settings = get_settings()
    works = repo.get_works_for_enrichment(
        category_slug=category,
        limit=limit,
        force=force,
    )
    if not works:
        console.print("[dim]Aucune oeuvre à enrichir.[/dim]")
        return 0, 0

    enricher = WikipediaFrEnricher(user_agent=settings.wikimedia_user_agent)
    success = 0
    with httpx.Client(timeout=20.0, follow_redirects=True) as http:
        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            BarColumn(),
            TaskProgressColumn(),
            console=console,
        ) as progress:
            task = progress.add_task(
                "Enrichissement Wikipédia FR...",
                total=len(works),
            )
            for work in works:
                result = enricher.enrich_work(work, http=http)
                repo.update_wikipedia_enrichment(int(work["id"]), result)
                if result.frwiki_pageviews_12m is not None:
                    success += 1
                progress.advance(task)
    return len(works), success


def _run_scoring(repo: BlindBoxRepository, category: str) -> int:
    works = repo.get_works_for_scoring(category)
    if not works:
        return 0
    updates = compute_category_notoriety(works)
    repo.update_scores(updates)
    return len(updates)


@app.command("init-db")
def init_db() -> None:
    """Initialise la base SQLite et les catégories par défaut."""
    settings = get_settings()
    repo = BlindBoxRepository(settings.db_path)
    repo.init_db()
    console.print(f"[green]Base initialisée :[/green] {settings.db_path}")


@collect_app.command("animated-films")
def collect_animated_films(
    source: Literal["auto", "tmdb", "wikidata"] = typer.Option(
        "auto",
        "--source",
        help="Source de collecte : auto, tmdb ou wikidata.",
    ),
    limit: int = typer.Option(
        50,
        "--limit",
        min=1,
        max=1000,
        help="Nombre maximal de films d'animation à collecter.",
    ),
    enrich: bool = typer.Option(
        True,
        "--enrich/--no-enrich",
        help="Enrichir automatiquement avec Wikipédia FR (vues 12 mois).",
    ),
    score: bool = typer.Option(
        True,
        "--score/--no-score",
        help="Recalculer les scores de notoriété et paliers de difficulté.",
    ),
) -> None:
    """Collecte des films d'animation et les insère dans la base locale."""
    settings = get_settings()
    repo = _open_repo()

    chosen_source = source
    if chosen_source == "auto":
        if settings.has_tmdb_credentials:
            chosen_source = "tmdb"
        else:
            chosen_source = "wikidata"
            console.print(
                "[yellow]Aucune clé TMDB détectée : utilisation de Wikidata "
                "(sans clé API). Ajoute TMDB_API_KEY dans .env pour activer TMDB.[/yellow]"
            )

    if chosen_source == "tmdb":
        if not settings.has_tmdb_credentials:
            console.print(
                "[red]Erreur :[/red] TMDB_API_KEY ou TMDB_READ_ACCESS_TOKEN "
                "est requis pour --source tmdb."
            )
            raise typer.Exit(code=1)
        collector = TmdbAnimatedFilmCollector(
            api_key=settings.tmdb_api_key,
            read_access_token=settings.tmdb_read_access_token,
        )
    else:
        collector = WikidataAnimatedFilmCollector(
            user_agent=settings.wikimedia_user_agent,
        )

    console.print(
        f"Collecte de jusqu'à [bold]{limit}[/bold] films d'animation via "
        f"[cyan]{collector.name}[/cyan]..."
    )
    candidates = collector.collect(limit=limit)

    created_count = 0
    updated_count = 0
    for candidate in candidates:
        _work_id, created = repo.upsert_work(candidate)
        if created:
            created_count += 1
        else:
            updated_count += 1

    console.print(
        f"[green]Collecte terminée :[/green] {len(candidates)} reçus "
        f"({created_count} ajoutés, {updated_count} mis à jour)."
    )

    if enrich:
        total, with_views = _run_enrichment(
            repo=repo,
            category="animated_film",
            limit=None,
            force=False,
        )
        if total > 0:
            console.print(
                f"[green]Enrichissement terminé :[/green] {with_views}/{total} "
                "avec vues Wikipédia FR."
            )

    if score:
        scored = _run_scoring(repo, "animated_film")
        console.print(
            f"[green]Scoring terminé :[/green] {scored} oeuvres classées."
        )


@enrich_app.command("wikipedia-fr")
def enrich_wikipedia_fr(
    category: str = typer.Option(
        "animated_film",
        "--category",
        help="Slug de la catégorie à enrichir.",
    ),
    limit: int | None = typer.Option(
        50,
        "--limit",
        min=1,
        help="Nombre maximal d'oeuvres à enrichir.",
    ),
    force: bool = typer.Option(
        False,
        "--force",
        help="Forcer la mise à jour même si déjà enrichi.",
    ),
) -> None:
    """Enrichit les oeuvres avec les vues mensuelles de fr.wikipedia.org (12 mois)."""
    repo = _open_repo()
    total, with_views = _run_enrichment(
        repo=repo,
        category=category,
        limit=limit,
        force=force,
    )
    console.print(
        f"[green]Terminé :[/green] {with_views}/{total} oeuvres enrichies avec vues FR."
    )


@app.command("score")
def score_command(
    category: str = typer.Option(
        "animated_film",
        "--category",
        help="Slug de la catégorie à scorer.",
    ),
) -> None:
    """Recalcule les scores de notoriété FR et les paliers de difficulté."""
    repo = _open_repo()
    scored = _run_scoring(repo, category)
    if scored == 0:
        console.print(f"[yellow]Aucune oeuvre trouvée dans '{category}'.[/yellow]")
        return
    console.print(
        f"[green]Scoring terminé :[/green] {scored} oeuvres classées dans '{category}'."
    )


@app.command("list")
def list_command(
    category: str | None = typer.Option(
        None,
        "--category",
        help="Filtrer par slug de catégorie (ex. animated_film).",
    ),
    difficulty: str | None = typer.Option(
        None,
        "--difficulty",
        help="Filtrer par difficulté : easy, medium, hard, expert.",
    ),
    search: str | None = typer.Option(
        None,
        "--search",
        help="Recherche texte (titre FR, VO ou alias).",
    ),
    limit: int = typer.Option(
        25,
        "--limit",
        min=1,
        max=200,
        help="Nombre maximal de lignes à afficher.",
    ),
) -> None:
    """Affiche les oeuvres stockées triées par notoriété décroissante."""
    repo = _open_repo()
    rows = repo.list_works(
        category_slug=category,
        difficulty=difficulty,
        search=search,
        limit=limit,
    )
    if not rows:
        console.print("[yellow]Aucune oeuvre ne correspond aux filtres.[/yellow]")
        return

    table = Table(title=f"Oeuvres BlindBox ({len(rows)} affichées)")
    table.add_column("Titre FR", style="bold")
    table.add_column("Année", justify="right")
    table.add_column("Vues Wiki FR 12m", justify="right")
    table.add_column("Score", justify="right")
    table.add_column("Difficulté")
    table.add_column("Source")
    table.add_column("Alias", justify="right")

    for row in rows:
        year = str(row["release_year"]) if row["release_year"] else "-"
        views = (
            f"{int(row['frwiki_pageviews_12m']):,}".replace(",", " ")
            if row["frwiki_pageviews_12m"] is not None
            else "-"
        )
        score_str = (
            f"{float(row['notoriety_score']):.1f}"
            if row["notoriety_score"] is not None
            else "-"
        )
        tier = row["difficulty_tier"] or "-"
        tier_style = _DIFFICULTY_STYLES.get(tier, "dim")
        table.add_row(
            str(row["title_fr"]),
            year,
            views,
            score_str,
            f"[{tier_style}]{tier}[/{tier_style}]",
            str(row["source_primary"]),
            str(row["alias_count"]),
        )

    console.print(table)


def _format_duration_ms(duration_ms: int | None) -> str:
    if duration_ms is None:
        return "-"
    total_sec = max(0, int(round(duration_ms / 1000)))
    minutes, seconds = divmod(total_sec, 60)
    return f"{minutes}:{seconds:02d}"


@tracks_app.command("resolve")
def tracks_resolve(
    category: str = typer.Option(
        "animated_film",
        "--category",
        help="Slug de la catégorie à traiter.",
    ),
    limit: int = typer.Option(
        25,
        "--limit",
        min=1,
        max=1000,
        help="Nombre maximal d'oeuvres à traiter (par notoriété décroissante).",
    ),
    per_work: int = typer.Option(
        3,
        "--per-work",
        min=1,
        max=10,
        help="Nombre cible de pistes par oeuvre.",
    ),
    difficulty: str | None = typer.Option(
        None,
        "--difficulty",
        help="Filtrer par difficulté : easy, medium, hard, expert.",
    ),
    search: str | None = typer.Option(
        None,
        "--search",
        help="Filtrer les oeuvres par recherche texte.",
    ),
    force: bool = typer.Option(
        False,
        "--force",
        help="Réinitialiser et recalculer les pistes même pour les oeuvres déjà traitées.",
    ),
    youtube: bool = typer.Option(
        True,
        "--youtube/--no-youtube",
        help="Matcher chaque piste vers YouTube via yt-dlp (sinon Deezer seul).",
    ),
) -> None:
    """Associe à chaque oeuvre une liste de pistes musicales et liens YouTube."""
    settings = get_settings()
    repo = _open_repo()

    works = repo.get_works_for_track_resolution(
        category_slug=category,
        limit=limit,
        min_tracks=1,
        force=force,
        search=search,
        difficulty=difficulty,
    )
    if not works:
        console.print("[dim]Aucune oeuvre à résoudre (déjà traitées ou aucun résultat).[/dim]")
        return

    credits_fetcher = TmdbCreditsFetcher(
        api_key=settings.tmdb_api_key,
        read_access_token=settings.tmdb_read_access_token,
    )
    resolver = TrackResolver(
        credits_fetcher=credits_fetcher,
        deezer_finder=DeezerSoundtrackFinder(),
        youtube_matcher=YouTubeTrackMatcher(),
        use_youtube=youtube,
    )

    added_total = 0
    updated_total = 0
    yt_count = 0
    dz_count = 0
    works_without_tracks = 0

    with httpx.Client(timeout=20.0, follow_redirects=True) as http:
        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            BarColumn(),
            TaskProgressColumn(),
            console=console,
        ) as progress:
            task = progress.add_task(
                "Résolution des pistes audio...",
                total=len(works),
            )
            for work in works:
                work_id = int(work["id"])
                short_name = str(work.get("title_fr") or "")[:35]
                progress.update(task, description=f"Pistes : {short_name}")

                if force:
                    repo.delete_tracks_for_work(work_id)

                found_tracks, composers = resolver.resolve_work(
                    work,
                    per_work=per_work,
                    http=http,
                    refresh_composers=force,
                )
                if composers is not None:
                    repo.update_work_metadata(work_id, {"composers": composers})

                if not found_tracks:
                    works_without_tracks += 1
                else:
                    for tr in found_tracks:
                        _tid, created = repo.upsert_track(tr)
                        if created:
                            added_total += 1
                        else:
                            updated_total += 1
                        if tr.source_provider == "youtube":
                            yt_count += 1
                        else:
                            dz_count += 1

                progress.advance(task)

    console.print(
        f"[green]Résolution terminée :[/green] {len(works)} oeuvres traitées | "
        f"{added_total} pistes ajoutées, {updated_total} mises à jour "
        f"(YouTube: {yt_count}, Deezer: {dz_count}) | "
        f"sans piste: {works_without_tracks}"
    )


@tracks_app.command("list")
def tracks_list(
    category: str | None = typer.Option(
        None,
        "--category",
        help="Filtrer par slug de catégorie.",
    ),
    search: str | None = typer.Option(
        None,
        "--search",
        help="Filtrer par titre de film, piste ou artiste.",
    ),
    limit: int = typer.Option(
        30,
        "--limit",
        min=1,
        max=200,
        help="Nombre maximal de pistes à afficher.",
    ),
    urls: bool = typer.Option(
        True,
        "--urls/--no-urls",
        help="Afficher la colonne URL.",
    ),
) -> None:
    """Affiche les pistes audio associées aux oeuvres."""
    repo = _open_repo()
    rows = repo.list_tracks(
        category_slug=category,
        search=search,
        limit=limit,
    )
    if not rows:
        console.print("[yellow]Aucune piste ne correspond aux filtres.[/yellow]")
        return

    table = Table(title=f"Pistes BlindBox ({len(rows)} affichées)")
    table.add_column("Film", style="bold")
    table.add_column("Piste")
    table.add_column("Artiste")
    table.add_column("Durée", justify="right")
    table.add_column("Source")
    table.add_column("Stratégie")
    if urls:
        table.add_column("URL", overflow="fold")

    for row in rows:
        try:
            meta = json.loads(row.get("metadata_json") or "{}")
        except json.JSONDecodeError:
            meta = {}
        strategy = str(meta.get("discovery_strategy") or "-")
        provider = str(row["source_provider"])
        prov_style = "red" if provider == "youtube" else "magenta"
        values = [
            str(row["work_title_fr"]),
            str(row["title"]),
            str(row["artist"] or "-"),
            _format_duration_ms(row.get("duration_ms")),
            f"[{prov_style}]{provider}[/{prov_style}]",
            strategy,
        ]
        if urls:
            values.append(str(row["source_url"] or "-"))
        table.add_row(*values)

    console.print(table)


@app.command("stats")
def stats_command() -> None:
    """Affiche un résumé du contenu de la base locale."""
    repo = _open_repo()
    stats = repo.get_stats()

    console.print(
        f"[bold]Total oeuvres :[/bold] {stats['total_works']}  |  "
        f"[bold]Enrichies Wiki FR :[/bold] {stats['enriched_works']}  |  "
        f"[bold]Avec pistes :[/bold] {stats['works_with_tracks']}  |  "
        f"[bold]Pistes :[/bold] {stats['total_tracks']}  |  "
        f"[bold]Alias :[/bold] {stats['total_aliases']}"
    )

    cat_table = Table(title="Par catégorie")
    cat_table.add_column("Slug", style="cyan")
    cat_table.add_column("Catégorie")
    cat_table.add_column("Oeuvres", justify="right")
    cat_table.add_column("Enrichies Wiki FR", justify="right")
    cat_table.add_column("Avec pistes", justify="right")
    for row in stats["by_category"]:
        cat_table.add_row(
            str(row["slug"]),
            str(row["label_fr"]),
            str(row["count"]),
            str(row["enriched"] or 0),
            str(row["with_tracks"] or 0),
        )
    console.print(cat_table)

    if stats["by_difficulty"]:
        diff_table = Table(title="Par difficulté")
        diff_table.add_column("Palier")
        diff_table.add_column("Oeuvres", justify="right")
        order = {"easy": 0, "medium": 1, "hard": 2, "expert": 3, "unscored": 4}
        for row in sorted(
            stats["by_difficulty"],
            key=lambda r: order.get(str(r["difficulty_tier"]), 99),
        ):
            tier = str(row["difficulty_tier"])
            style = _DIFFICULTY_STYLES.get(tier, "dim")
            diff_table.add_row(f"[{style}]{tier}[/{style}]", str(row["count"]))
        console.print(diff_table)
