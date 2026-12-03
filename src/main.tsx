import React from 'react';
import ReactDOM from 'react-dom/client';
// Global styles come first so component stylesheets can override the Tailwind base layer.
import './index.css';
import { App } from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
