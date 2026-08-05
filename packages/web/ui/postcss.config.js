import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const uiRoot = dirname(fileURLToPath(import.meta.url));

export default {
  plugins: {
    tailwindcss: { config: join(uiRoot, 'tailwind.config.js') },
    autoprefixer: {},
  },
};
