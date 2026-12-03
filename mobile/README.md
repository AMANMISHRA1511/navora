# Navora for Android

One app for branch staff, delivery captains and customers. It uses the same Navora website API, accounts, orders, bookings and branch permissions. The website dashboard handles venue registration, verification, staff provisioning, guest QR codes and menu settings.

## Run locally

Start the Navora website and API from the main project. Install Flutter 3.47 or newer with Dart 3.14 and an Android SDK. From this directory, run:

```bash
flutter pub get
flutter analyze
flutter test
flutter run --dart-define=NAVORA_BASE_URL=http://10.0.2.2:3000
```

The example URL reaches a website on the Android emulator host. Sign in with your staff ID or email. The first sign-in with a temporary password opens the password change screen. The app displays the branches and desks the logged-in user can access. Order, booking and delivery updates refresh while the app is open. Customer orders include an auto-refreshing dish-by-dish estimate.

## Build for your store account

Set the website's HTTPS origin, including the hostname used for secure cookies. Confirm your package identifier and increment the version in `pubspec.yaml` for new store uploads. Put your signing settings in a private `android/key.properties` file with fields `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Keep the keystore and credentials outside source control.

```bash
flutter build appbundle --dart-define=NAVORA_BASE_URL=https://your-navora-website.example
flutter build apk --dart-define=NAVORA_BASE_URL=https://your-navora-website.example
```

The signed Android App Bundle is the Google Play upload. Confirm the accepted package format and signing requirements in your Indus Appstore developer account before uploading. Test a signed build on a device, and complete your store's privacy and data safety disclosures. The app stores the session in Android secure storage. Server webhooks use a separately configured receiver. App notifications currently appear while the app is open.
