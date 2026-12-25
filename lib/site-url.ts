const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const origin = process.env.SITE_URL || (domain && `https://${domain}`);

export const siteUrl = origin ? new URL(origin).origin : undefined;
