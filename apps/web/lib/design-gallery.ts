/**
 * The gallery shows sample data for design review. It is closed in production unless a deployment
 * opens it on purpose, so sample figures can never be mistaken for a live page.
 */
export function isDesignGalleryEnabled(env: Record<string, string | undefined>): boolean {
  return env['NODE_ENV'] !== 'production' || env['DESIGN_GALLERY'] === 'true';
}
