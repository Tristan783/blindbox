import { getBasenameLower } from '../engine/playlist';

export interface LocalClipEntry {
  key: string;
  file: File;
  url: string;
}

const AUDIO_EXT_RE = /\.(mp3|opus|ogg|m4a|wav|webm)$/i;

export class LocalClipStore {
  private entries = new Map<string, LocalClipEntry>();
  private folderName: string | null = null;

  loadFromFileList(files: FileList | File[]): {
    folderName: string | null;
    totalAudioFiles: number;
    keys: Set<string>;
  } {
    this.clear();

    const fileArray = Array.from(files);
    let detectedFolder: string | null = null;

    for (const file of fileArray) {
      const name = file.name;
      if (!file.type.startsWith('audio/') && !AUDIO_EXT_RE.test(name)) {
        continue;
      }

      if (!detectedFolder) {
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
        if (rel && rel.includes('/')) {
          detectedFolder = rel.split('/')[0];
        }
      }

      const key = getBasenameLower(name);
      if (!key) continue;

      const existing = this.entries.get(key);
      if (existing) {
        URL.revokeObjectURL(existing.url);
      }

      this.entries.set(key, {
        key,
        file,
        url: URL.createObjectURL(file),
      });
    }

    this.folderName = detectedFolder;
    return {
      folderName: this.folderName,
      totalAudioFiles: this.entries.size,
      keys: this.getKeys(),
    };
  }

  getEntry(key: string): LocalClipEntry | undefined {
    return this.entries.get(key.toLowerCase());
  }

  getKeys(): Set<string> {
    return new Set(this.entries.keys());
  }

  getFolderName(): string | null {
    return this.folderName;
  }

  getSize(): number {
    return this.entries.size;
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      URL.revokeObjectURL(entry.url);
    }
    this.entries.clear();
    this.folderName = null;
  }
}
