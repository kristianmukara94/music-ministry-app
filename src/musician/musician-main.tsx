import { createRoot } from 'react-dom/client';
import './old-browsers';
import './musician.css';
import { MusicianApp } from './MusicianApp';

// The Musicians View's entry: its own page (musician.html), built next to the Electron app's, and served at /musician on its own port by
// electron/musician-server.js. It has its own plain stylesheet: the app's needs a newer browser than many tablets on a music stand have.
createRoot(document.getElementById('root')!).render(<MusicianApp />);
