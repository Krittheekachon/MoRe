import { audioConfig, soundPath, type AudioEvent, type Voice } from "./catalog";

type Media = Pick<HTMLAudioElement, "src" | "currentTime" | "muted" | "play" | "pause" | "onended" | "onerror"> & {
  volume?: number;
};

/** One player, no queue. Uses pure native <audio> without Web Audio hijacking so output never goes silent. */
export class TrainingAudioController {
  private media: Media | null = null;
  private unlocked = false;
  private unlockTask: Promise<void> | null = null;
  private finish: ((played: boolean) => void) | null = null;
  private current: string | null = null;
  private priority = 0;
  private startedAt = -Infinity;
  private lastEnd = new Map<string, number>();
  enabled = audioConfig.enabled;
  voice: Voice = audioConfig.voice;
  constructor(private create: () => Media = () => new Audio(), private now = () => performance.now()) {}

  private ensureMedia() {
    if (!this.media) {
      this.media = this.create();
      if ("volume" in this.media) this.media.volume = 1;
    }
    return this.media;
  }

  unlock(): Promise<void> {
    const media = this.ensureMedia();
    if (this.unlocked || this.current) return this.unlockTask ?? Promise.resolve();
    if (this.unlockTask) return this.unlockTask;
    media.src = soundPath(this.voice, 1)!;
    media.muted = true;
    this.unlockTask = (async () => {
      try {
        await media.play();
        this.unlocked = true;
      } catch {
        /* Autoplay may require another gesture. */
      } finally {
        if (!this.current) {
          media.pause();
          media.currentTime = 0;
        }
        media.muted = false;
        this.unlockTask = null;
      }
    })();
    return this.unlockTask;
  }

  configure(enabled: boolean, voice: Voice) {
    if (enabled !== this.enabled || voice !== this.voice) {
      this.stop();
      this.lastEnd.clear();
    }
    this.enabled = enabled;
    this.voice = voice;
  }

  stop() {
    this.finish?.(false);
    this.media?.pause();
    this.current = null;
    this.priority = 0;
    this.startedAt = -Infinity;
  }

  clearGuidanceCooldown() { this.lastEnd.clear(); }
  cancelGuidance() { if (this.priority === 1) this.stop(); }
  cancel(event: AudioEvent) { if (this.current === event) this.stop(); }

  play(event: AudioEvent | number | "whistle", priority = 1, timeoutMs = audioConfig.playbackTimeoutMs): Promise<boolean> {
    const key = String(event);
    const path = event === "whistle" ? "/audio/shared/Whistle Sound Effect Ringtone.mp3" : soundPath(this.voice, event);
    const now = this.now();

    // Check every guard BEFORE stopping the currently playing clip so a blocked/cooldown
    // event never silences an active guidance clip.
    if (!this.enabled || !path || this.current === key) return Promise.resolve(false);
    if (this.current) {
      if (priority < this.priority) return Promise.resolve(false);
      if (priority === this.priority && priority !== 1 && priority !== 5) return Promise.resolve(false);
      if (priority === 1 && this.priority === 1 && now - this.startedAt < audioConfig.guidanceMinPlayMs) {
        return Promise.resolve(false);
      }
    }
    if (priority === 1 && now - (this.lastEnd.get(key) ?? -Infinity) < audioConfig.cooldownMs) {
      return Promise.resolve(false);
    }

    this.stop();
    const media = this.ensureMedia();
    if ("volume" in media) media.volume = 1;
    this.current = key;
    this.priority = priority;
    this.startedAt = now;
    return new Promise(resolve => {
      let done = false;
      const timer = setTimeout(() => finish(false, false), timeoutMs);
      const finish = (played: boolean, recordCooldown = played) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        media.onended = null;
        media.onerror = null;
        media.pause();
        const elapsed = this.now() - this.startedAt;
        if (recordCooldown || elapsed >= audioConfig.guidanceMinPlayMs) {
          this.lastEnd.set(key, this.now());
        }
        this.current = null;
        this.priority = 0;
        this.startedAt = -Infinity;
        this.finish = null;
        resolve(played);
      };
      this.finish = (played) => finish(played, false);
      media.src = path;
      media.currentTime = 0;
      media.muted = false;
      media.onended = () => finish(true, true);
      media.onerror = () => finish(false, false);
      try {
        void media.play().catch(() => {
          this.unlocked = false;
          finish(false, false);
        });
      } catch {
        this.unlocked = false;
        finish(false, false);
      }
    });
  }
}
