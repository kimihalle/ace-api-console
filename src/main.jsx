import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './components/console-dark-base.css';
import './components/console-dark-data.css';
import './components/console-dark-catalog.css';
import './components/console-dark-account.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
