# Android-app in Google Play zetten

Account: Google Play Console, organisatie **The Badass Group B.V.** Een organisatieaccount hoeft geen verplichte
testperiode met 12 testers te doen; de app mag na de controle door Google meteen openbaar.

| | |
|---|---|
| Pakketnaam | `com.thebadassgroup.thehunt` (staat vast zodra de eerste build is geüpload) |
| Naam in de store | Escape Game The Hunt (onder het icoon: The Hunt) |
| Privacyverklaring | https://escapegamethehunt.badassgames.nl/privacy |
| Store-afbeeldingen | projectmap `store/`: `google-play-icoon-512.png`, `google-play-header-nl.png` / `-en.png` (1024 × 500), schermafbeeldingen in `store/android/nl` en `store/android/en` |

## 1. App aanmaken in de Play Console

Play Console → **Create app**: naam "Escape Game The Hunt", standaardtaal Nederlands, **Game**, **Free**, en de
verklaringen aanvinken.

## 2. Eerste build maken en met de hand uploaden

Google accepteert de eerste build alleen met de hand; daarna kan het automatisch.

1. GitHub → Actions → **App-build maken** → Run workflow: Telefoon `android`, Soort build `production`, vinkje
   "naar Google Play sturen" **uit**.
2. De build loopt op expo.dev (project gameappescapegamethehunt → Builds, 10 tot 30 minuten). Download daar het
   `.aab`-bestand.
3. Play Console → Test and release → Testing → **Internal testing** → Create new release → het `.aab` uploaden.
   Google beheert dan de ondertekensleutel (Play App Signing, standaard aan). Release opslaan en uitrollen naar de
   interne test.
4. Bij Internal testing → Testers: een lijst met e-mailadressen (Google-accounts) van het eigen team, en de
   deelnamelink naar die mensen sturen. Interne tests zijn binnen een paar minuten te installeren, zonder controle
   door Google.

## 3. Spellinks laten openen in de app

Play Console → Test and release → App integrity → **App signing key certificate**: kopieer de SHA-256-vingerafdruk
en zet die bij Vercel als `ANDROID_SHA256_FINGERPRINTS` (zie [spellinks.md](spellinks.md)), daarna opnieuw deployen.

## 4. App content (Policy → App content)

| Onderdeel | Invullen |
|---|---|
| Privacy policy | https://escapegamethehunt.badassgames.nl/privacy |
| App access | "All or some functionality is restricted": spelcode **APPREVIEW** (event "App Review Apple en Google (niet verwijderen)", testmodus, blijft open), met de uitleg "Enter the game code APPREVIEW on the first screen, choose any team name and tap Start. Game master mode: code GAME751." Zonder werkende code keurt Google de app af. |
| Ads | Nee |
| Content rating | Vragenlijst invullen (categorie Game). Geen geweld, geen gokken; er is een teamchat tussen spelers, dus "users can interact" = ja |
| Target audience | 13+ (de app is niet voor jonge kinderen gemaakt; kies geen leeftijd onder 13, anders gelden de strenge kinderregels) |
| Data safety | Zie hieronder |
| Foreground service permissions | "Location", met de tekst uit [toestemmingen.md](toestemmingen.md). Google vraagt er een korte video (YouTube-link, mag "niet vermeld") bij: aanmelden → start → telefoon op slot → opdracht opent op locatie met melding |
| Government apps, financial features, health | Nee |

**Data safety** (wat de app verzamelt, alles versleuteld verstuurd, niet gedeeld met derden, niet verkocht):

| Gegeven | Waarom | Verplicht |
|---|---|---|
| Precise location | App functionality (opdrachten openen op locatie, live kaart voor de spelleiding) | Ja |
| Name (teamnaam) | App functionality | Ja |
| Phone number | App functionality (spelleiding kan bellen) | Nee, optioneel |
| Photos and videos | App functionality (foto-opdrachten, fotowall, fotoboek) | Nee |
| Messages (teamchat) | App functionality | Nee |
| App interactions (antwoorden, punten) | App functionality | Ja |

Gebruikers kunnen vragen hun gegevens te laten verwijderen via het contactadres in de privacyverklaring.

## 5. Storevermelding (Grow users → Store presence → Main store listing)

**Korte beschrijving** (max. 80 tekens)

- NL: Ontsnap aan de hunters: los puzzels op in de stad en vind het extractiepunt.
- EN: Escape the hunters: solve puzzles across the city and find the extraction point.

**Volledige beschrijving**

NL:

> Escape Game The Hunt is een buitenspel voor teams. Jullie lopen door de stad, lossen puzzels op en zoeken samen de
> code van het extractiepunt, terwijl de hunters jullie op de hielen zitten.
>
> - Opdrachten gaan vanzelf open als jullie op de juiste plek zijn, ook met de telefoon in je zak
> - Puzzels, foto-opdrachten en hints, met punten en een live ranglijst
> - Teamchat met de spelleiding
> - Werkt ook als het bereik even wegvalt
>
> Je hebt een spelcode nodig van de spelleiding. Boek een spel op badassgames.nl.

EN:

> Escape Game The Hunt is an outdoor game for teams. Walk through the city, solve puzzles and find the code of the
> extraction point together, with the hunters right behind you.
>
> - Tasks open automatically when you reach the right spot, even with the phone in your pocket
> - Puzzles, photo tasks and hints, with points and a live leaderboard
> - Team chat with the game master
> - Keeps working when you briefly lose signal
>
> You need a game code from your game master. Book a game at badassgames.nl.

Afbeeldingen: app-icoon 512 × 512, feature graphic 1024 × 500, en de zes schermafbeeldingen per taal (zie boven).
Categorie: Adventure. Contact-e-mail en website invullen.

## Test-events

Alle in testmodus en open, op de hunt Groningen. Testteams tellen niet mee in de resultaten.

| Spelcode | Spelleidercode | Wat |
|---|---|---|
| APPREVIEW | GAME751 | Voor de keurders van Google en Apple. Niet verwijderen |
| TEST | | Bestaand test-event, met teamchat |
| TEST1 | | Zelf starten, zonder chat |
| TEST2 | LEIDER2 | Met teamchat en spelleider |
| TEST3 | LEIDER3 | De spelleider start alle teams tegelijk |

## 6. Naar productie

Als de interne test goed is: Test and release → **Production** → Countries/regions: eerst alleen **Nederland**. Daarna
Spanje, Frankrijk, Portugal, Italië, Duitsland en het Verenigd Koninkrijk toevoegen (Production → Countries/regions →
Add countries, geen nieuwe build nodig); zet dan ook de storevermelding in die talen (Store presence → Main store listing
→ Manage translations) → Create new release → de build uit de interne test toevoegen ("Add from library") → Review →
Send for review. De eerste controle door Google duurt meestal een paar dagen, soms langer.

## Volgende versies automatisch

Na de eerste upload kan een build vanzelf naar Google Play:

1. Google Cloud → service account met een JSON-sleutel; in de Play Console → Users and permissions → dat
   service-account uitnodigen met rechten om releases te beheren.
2. expo.dev → project → Credentials → Android → **Google Service Account Key** → het JSON-bestand uploaden (nooit in
   GitHub zetten).
3. Daarna bij **App-build maken** het vinkje "naar Google Play sturen" aan. De build komt als concept in de interne
   test (`apps/player/eas.json` → `submit.production`), en je zet hem zelf door naar productie.

Het versienummer voor Google (versionCode) telt vanzelf op bij elke production-build. Kleine wijzigingen zonder nieuwe
toestemmingen of telefoononderdelen kunnen ook zonder nieuwe build, via een update.
