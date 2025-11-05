import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import './index.css';
import 'leaflet/dist/leaflet.css';

const ROOT_ELEMENT_ID = 'root';

// Mount the React application to the DOM.
function bootstrap(): void {
  const rootElement = document.getElementById(ROOT_ELEMENT_ID);
  if (!rootElement) {
    throw new Error('Root element not found');
  }

  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

bootstrap();
