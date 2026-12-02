// Configuración de Firebase
// Configuración real del proyecto "bitacora-high-stakes"

const SUPERADMIN_EMAIL = 'corraljm21@gmail.com';

const firebaseConfig = {
  apiKey: "AIzaSyD0l5G0m876KUZYwDeoEVenWE_CCfcfFec",
  authDomain: "bitacora-high-stakes.firebaseapp.com",
  projectId: "bitacora-high-stakes",
  storageBucket: "bitacora-high-stakes.firebasestorage.app",
  messagingSenderId: "112704670494",
  appId: "1:112704670494:web:b491988862220968e9570f",
  measurementId: "G-1G2SCP2439"
};

// Inicializar Firebase
firebase.initializeApp(firebaseConfig);

// Obtener servicios
const auth = firebase.auth();
const db = firebase.firestore();

// Configuración de Firestore (simplificada para evitar warnings)
try {
  db.settings({
    cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED,
    ignoreUndefinedProperties: true,
    merge: true
  });
} catch (error) {
  // Los settings ya fueron aplicados, ignorar error
}

// Emulator hook: only on localhost with ?emulator=1 (never in production hostnames)
(function connectEmulatorsIfRequested() {
  try {
    const host = window.location.hostname;
    const params = new URLSearchParams(window.location.search);
    const local = host === 'localhost' || host === '127.0.0.1';
    if (!local || params.get('emulator') !== '1') return;
    console.info('[firebase] Conectando a emuladores locales');
    auth.useEmulator('http://127.0.0.1:9099');
    db.useEmulator('127.0.0.1', 8080);
    window.__BHS_EMULATORS__ = true;
  } catch (err) {
    console.warn('[firebase] No se pudieron conectar emuladores:', err);
  }
})();

// Habilitar persistencia offline (omitir en modo emulador para pruebas deterministas)
if (!window.__BHS_EMULATORS__) {
  db.enablePersistence({ synchronizeTabs: true })
    .then(() => {
      console.log('✅ Persistencia offline habilitada');
    })
    .catch((err) => {
      if (err.code == 'failed-precondition') {
        console.log('⚠️ Persistencia falló - múltiples pestañas abiertas');
      } else if (err.code == 'unimplemented') {
        console.log('⚠️ Persistencia no soportada por el navegador');
      } else {
        console.log('⚠️ Error en persistencia:', err);
      }
    });
}
