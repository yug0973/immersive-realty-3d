import React from 'react';
import ReactDOM from 'react-dom/client';
// Global styles come first so component stylesheets can override the Tailwind base layer.
import './index.css';
import '@fontsource/shippori-mincho/700.css';
import '@fontsource/shippori-mincho/800.css';
import '@fontsource/zen-kaku-gothic-new/400.css';
import '@fontsource/zen-kaku-gothic-new/700.css';
import '@fontsource-variable/archivo/wdth.css';
import 'lenis/dist/lenis.css';
import { App } from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
