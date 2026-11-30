// Regex patterns matching POSIX and Windows filesystem paths that could contain
// usernames, case IDs, or sample identifiers.
const POSIX_PATH_RE = /(?:^|[\s"'(=:,])(\/(?:Users|home|Volumes|var|tmp|mnt|media|opt|srv|private|root|data|cases|samples|Desktop|Documents)[^\s"'(),;]*)/gi;
const WIN_PATH_RE = /[A-Za-z]:\\(?:[^\\\s"'(),;<>|]+\\)*[^\\\s"'(),;<>|]*/g;
const UNC_PATH_RE = /\\\\[^\s"'(),;<>|]+\\[^\s"'(),;<>|]+/g;
const FILE_EXT_PATH_RE = /(?:\/[^\s"'(),;]+)+\.(?:bam|cram|vcf|vcf\.gz|bed|fa|fasta|fai|bai|crai|xlsx|txt|log)/gi;

export function scrubString(input: string): string {
  if (!input) return input;
  return input
    .replace(FILE_EXT_PATH_RE, "<path>")
    .replace(WIN_PATH_RE, "<path>")
    .replace(UNC_PATH_RE, "<path>")
    .replace(POSIX_PATH_RE, (match, p1: string) => match.replace(p1, "<path>"));
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[redacted]";
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/path|file|dir|folder|line|vcf|bed|bam|cram|sample|command|cmd/i.test(k)) {
        out[k] = "[redacted]";
      } else {
        out[k] = scrubValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function scrubSentryEvent(event: Record<string, any>): any {
  if (!event) return null;

  // Drop network disconnection noise
  if (event.exception?.values) {
    const first = event.exception.values[0];
    if (first?.type === "NetworkError" && first?.value?.includes("net::ERR_INTERNET_DISCONNECTED")) {
      return null;
    }
    for (const ex of event.exception.values) {
      if (typeof ex.value === "string") {
        ex.value = scrubString(ex.value);
      }
      if (ex.stacktrace?.frames) {
        for (const frame of ex.stacktrace.frames) {
          if (typeof frame.abs_path === "string") frame.abs_path = scrubString(frame.abs_path);
          if (typeof frame.filename === "string") frame.filename = scrubString(frame.filename);
        }
      }
    }
  }

  if (typeof event.message === "string") {
    event.message = scrubString(event.message);
  }
  if (event.logentry?.formatted && typeof event.logentry.formatted === "string") {
    event.logentry.formatted = scrubString(event.logentry.formatted);
  }
  if (event.logentry?.message && typeof event.logentry.message === "string") {
    event.logentry.message = scrubString(event.logentry.message);
  }

  // Strip potentially identifying user/request/extra/breadcrumb data
  delete event.user;
  delete event.server_name;
  if (event.extra) {
    event.extra = scrubValue(event.extra) as Record<string, unknown>;
  }
  if (event.tags) {
    event.tags = scrubValue(event.tags) as Record<string, string>;
  }
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((b: any) => ({
      ...b,
      message: typeof b?.message === "string" ? scrubString(b.message) : undefined,
      data: b?.data ? scrubValue(b.data) : undefined,
    }));
  }

  return event;
}
