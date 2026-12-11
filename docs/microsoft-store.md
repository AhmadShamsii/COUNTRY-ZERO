# Kliminate in the Microsoft Store (free, about 30 minutes)

Windows users search the Store for "geography game" and "quiz". Microsoft made Store registration free for
individual developers in September 2025, and PWABuilder turns kliminate.com into a Store package without code.

The web manifest now carries what the Store and PWABuilder check for: a stable `id`, categories, and wide and
narrow screenshots (`public/screenshots/`). The installed app is kliminate.com itself, so every update to the
site reaches Store users immediately.

## Steps

1. Register as an individual developer (free): storedeveloper.microsoft.com, sign in with a Microsoft account,
   verify identity.
2. In Partner Center > Apps and games > New product > MSIX or PWA app, reserve the name **Kliminate**.
   Open Product identity and copy Package ID, Publisher ID and Publisher display name.
3. Go to pwabuilder.com, enter `https://kliminate.com`, Package for stores > Windows > paste the three values.
   Download the zip (it holds a .msixbundle and a classic package).
4. Partner Center > your app > Start submission:
   - Packages: upload the .msixbundle.
   - Properties: category **Games > Puzzle & trivia** (or Education > Reference). Privacy policy URL:
     `https://kliminate.com/privacy`.
   - Age ratings: the IARC questionnaire (no violence, no purchases, users can't chat): rated for everyone.
   - Store listing: description from the About text, the three screenshots in `public/screenshots/`,
     search terms: geography game, country quiz, world map quiz, daily puzzle, flags, capitals, trivia.
5. Submit. Certification usually takes 1 to 3 business days.

Store installs open `/?ref=pwa`, so they show up as `pwa` in the admin traffic sources.

## Google Play: not yet

New personal Google Play accounts must run a closed test with at least 12 testers for 14 days before
publishing. Revisit once Kliminate has a dozen regular players who would opt in.
