# Landing page implementation — v2 correction

The hero structure and imagery are aligned to the user-approved dark-violet design reference. The product preview is an illustration cropped from the approved visual reference, not a functional chat.

## Architecture

- Each Angular component uses external `.ts`, `.html` and `.scss` files.
- The route remains lazy-loaded.
- Theme state is owned by `ThemeService`.
- The backend is unchanged.

## Verification

Run `npm install`, `npm run build -w frontend` and `npm run dev:frontend` locally. Compare 1177x779 desktop screenshot and 390px mobile screenshot to approved design. Guest and Google sign-in are intentionally disabled pending implementation.
