/** How many of its own texts may be on their way back at once: letters typed faster than the screen renders. */
const PENDING = 8;

/** Tells a text that comes from outside from an editor's own coming back, maybe late: putting that one in the editor
 * would take back what was typed meanwhile. */
export class Echo {
  private told: string[] = [];

  constructor(
    private given: string,
    private version?: string | null,
  ) {}

  tell(text: string) {
    this.told = [...this.told, text].slice(-PENDING);
  }

  /** Whether `text`, given now to an editor that says `now`, is to replace it. With a `version`, that alone tells. */
  isNews(text: string, now: string, version?: string | null) {
    if (version !== undefined) {
      const same = version === this.version;
      this.version = version;
      return !same && text !== now;
    }
    if (text === this.given) return false;
    this.given = text;
    if (text !== now && this.told.includes(text)) return false;
    this.told = [];
    return text !== now;
  }
}
