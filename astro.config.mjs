import { defineConfig } from 'astro/config';

// `site` is the final address. Until the domain is switched over, the site is
// served from the workers.dev preview URL and kept out of search engines (see public/robots.txt).
export default defineConfig({
  site: 'https://ourkidsclimate.ca',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
