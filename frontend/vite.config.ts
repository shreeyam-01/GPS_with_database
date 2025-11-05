import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Export the Vite configuration for the transit tracker frontend.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
});
