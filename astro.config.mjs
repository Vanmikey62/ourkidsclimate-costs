import { defineConfig } from 'astro/config';

// `site` is the site's address (ourkidsclimate.ca); canonical and share links use it.
export default defineConfig({
  site: 'https://ourkidsclimate.ca',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
