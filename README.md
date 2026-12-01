# Kinagin Farm Forms – Mobile App Prototype

A mobile-first Progressive Web App (PWA) for Kinagin Farm employees to record field data on their phones.

## Forms included
- Spray Records (Freshcare-style fields)
- Insect Reports (trap counts + photo)
- Irrigation Records
- Fertigation of Blocks
- Harvesting Records
- Diesel & Petrol

## Cloud Sync (Google Sheets)
1. Create a Google Sheet and open Extensions → Apps Script.
2. Paste the code from `GoogleAppsScript.js`.
3. Deploy as Web App (Anyone can access).
4. In the phone app, open **Cloud Sync Settings** and paste the Web App URL.
5. New records are saved on the phone first, then appear in the Sheet (and stay saved on the phone).

### Offline use and syncing
- The app opens with no signal once it has been opened online one time.
- Records saved offline wait on the phone. The bar at the top shows **Online/Offline** and how many are **waiting to sync**; tap **Sync now** to send immediately.
- They send automatically when the phone comes back online, when the app is reopened, and every minute while online.
- A record is only marked as sent when the Google Sheet confirms it. Every record has a unique id, and the Apps Script ignores an id it has already stored, so a retry never creates a duplicate row.
- **After updating `GoogleAppsScript.js`**: paste it into Apps Script and use Deploy → Manage deployments → Edit → New version (the URL stays the same).
- When you publish a change to any app file, bump `CACHE` in `sw.js` so phones pick it up.

## How to use on a phone
1. Open the GitHub Pages link.
2. Tap the browser menu → “Add to Home Screen” / “Install App”.
3. Use it like a normal app. Data is stored on the phone first (works offline after first load).

This is a working prototype. It can be extended with more forms as needed.
