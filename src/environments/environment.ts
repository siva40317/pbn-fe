export const environment = {
  production: false,
  /**
   * Flip to true once you wire Firebase Auth + 2nd gen Cloud Functions.
   * Out of the box, the app runs 100% locally using seeded localStorage data.
   */
  useFirebaseBackend: false,
  apiBaseUrl: 'http://localhost:5001/your-project-id/asia-south1/api',
  whatsappNumber: '919999999999',
  brandName: 'PaletteCraft Studio',
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: 'your-project-id.firebaseapp.com',
    projectId: 'your-project-id',
    storageBucket: 'your-project-id.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:replace'
  }
};
