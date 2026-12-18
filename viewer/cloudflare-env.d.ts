declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET: R2Bucket;
    VIEW_TOKEN: string;
    INVITE_TOKEN: string;
    PUBLISH_TOKEN: string;
  }
}
