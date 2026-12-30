import 'dotenv/config';
import { z } from 'zod';

const optionalNonEmptyString = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().min(1).optional(),
);

export const envSchema = z.object({
  PORT: z.coerce.number().default(5006),
  // Interface the Fastify server binds. Default 0.0.0.0, NOT loopback: the
  // nginx gateway is a SEPARATE container and proxies to <slot>:5005 across the
  // docker network (ops/production/gateway/default.conf.template), so a
  // loopback bind makes /graphql, /api and /messenger unreachable in prod.
  // This is not an exposure: the app container publishes no host ports, so
  // 0.0.0.0 inside it is only reachable on the docker network. Override to
  // 127.0.0.1 when running the backend directly on a host.
  BIND_HOST: z.string().min(1).default('0.0.0.0'),
  MYSQL_HOST: z.string().min(1),
  MYSQL_PORT: z.coerce.number().default(3306),
  MYSQL_USER: z.string().min(1),
  MYSQL_PASSWORD: z.string().min(1),
  MYSQL_DB: z.string().default('bom_prd'),
  FAX_S3_BUCKET: z.string().optional(),
  FAX_S3_PUBLIC_URL: z.string().optional(),
  // Profile images are written to S3 whenever sandboxing is disabled. Keep the
  // clients explicitly regional even though EC2 instance metadata can currently
  // resolve the region, so containers remain portable and deterministic.
  S3_BUCKET: optionalNonEmptyString,
  S3_PUBLIC_URL: z.string().url().default('https://assets.bookofmormon.online'),
  CLOUDFRONT_DISTRIBUTION_ID: optionalNonEmptyString,
  AWS_REGION: z.string().min(1).default('us-west-2'),
  SANDBOX: z
    .string()
    .default('1')
    .transform((v) => v !== '0'),
  LOG_LEVEL: z.string().default('info'),
  // Transactional email (SES). When MAIL_FROM is unset the mailer falls back to
  // a console transport (logs instead of sending) — safe before creds land.
  // MAIL_PROVIDER selects the transport adapter (extend the enum + factory to
  // add e.g. 'sendgrid'). 'console' forces the log-only transport (staging).
  MAIL_PROVIDER: z.enum(['ses', 'console']).default('ses'),
  MAIL_FROM: z.string().optional(),
  MAIL_REGION: z.string().default('us-west-2'),
  MAIL_CONFIGURATION_SET: z.string().default('bom-transactional'),
  // Both switches are intentionally fail-closed. Deploying code or schema can
  // never start sending mail without an explicit production configuration.
  MAIL_SENDING_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  MAIL_SECURITY_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  MAIL_NOTIFICATIONS_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  MAIL_WORKER_INTERVAL_MS: z.coerce.number().int().min(250).default(1000),
  MAIL_SENDS_PER_SECOND: z.coerce.number().int().min(1).max(14).default(10),
  MAIL_MAX_TRANSACTIONAL_PER_RECIPIENT_HOUR: z.coerce.number().int().min(1).max(100).default(3),
  MAIL_MAX_NOTIFICATIONS_PER_USER_HOUR: z.coerce.number().int().min(1).max(100).default(3),
  MAIL_MAX_NOTIFICATIONS_PER_USER_DAY: z.coerce.number().int().min(1).max(100).default(8),
  MAIL_NONPROD_ALLOWLIST: z.string().default(''),
  MAIL_STAFF_USERS: z.string().default(''),
  MAIL_EVENT_QUEUE_URL: z.string().optional(),
  MAIL_UNSUBSCRIBE_SECRET: z.string().optional(),
  MAIL_RATE_LIMIT_SECRET: z.string().optional(),
  APP_BASE_URL: z.string().default('https://bom.kckern.net'),
  // Comma-separated usernames allowed to WRITE translations through POST /translate
  // (audit/update). Empty (default) disables the write actions entirely; reads (list/context)
  // only need a logged-in user.
  TRANSLATOR_USERS: z.string().default(''),
  SUPPORTED_LANGUAGES: z
    .string()
    .default('en,fr,de,nl,pt,ko,jpn,zh,ru,hi,eo,es,vn,tgl,th,ukr,tam,swe'),
  // Authentication provider. 'opaque' (default) delegates to the SessionStore
  // token table. 'jwt' and 'cognito' are reserved for future providers.
  AUTH_PROVIDER: z.enum(['opaque', 'jwt', 'cognito']).default('opaque'),
  // Study-group "member started studying" bell items (docs/specs/2026-11-30-studying-notifications.md).
  // Fail-closed: OFF unless explicitly 'true'. Keep it off in prod until the messenger rollout
  // flag replaces the host gate (decision D3).
  STUDY_NOTIFICATIONS_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  // Group types whose members are notified (decision D1). 'open' is never honoured, even if listed.
  STUDY_NOTIFICATION_GROUP_TYPES: z.string().default('private'),
}).superRefine((values, ctx) => {
  if (!values.SANDBOX && !values.S3_BUCKET) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['S3_BUCKET'],
      message: 'S3_BUCKET is required when SANDBOX=0',
    });
  }
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
