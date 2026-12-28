# Trainingslog

Een web-app (PWA) om je trainingen, lichaamsgewicht en cardio bij te houden. Je installeert hem op je Android-gsm via Chrome. Hij werkt offline, en al je gegevens blijven op je toestel.

## Hoe het in elkaar zit

Een PWA is een gewone website met twee extra bestanden. Daardoor kan je hem installeren als een app.

| Bestand | Wat het doet |
| --- | --- |
| `index.html` | De structuur: de vijf schermen, de navigatie onderaan en de rusttimer. Bijna leeg: de inhoud tekent JavaScript erin. |
| `styles.css` | Het uiterlijk. De kleuren staan bovenaan als variabelen en volgen de donkere modus van je gsm. |
| `js/app.js` | De logica: wat er gebeurt als je tikt, typt of opslaat. In de kop staat de inhoudstafel. |
| `js/db.js` | De opslag, in **IndexedDB**: een kleine database in je browser. |
| `js/plan.js` | Het standaardschema. Wordt alleen de eerste keer gebruikt. |
| `js/charts.js` | De grafieken, zelf getekend als SVG. Zo is er geen externe bibliotheek nodig. |
| `manifest.webmanifest` | Extra bestand 1: naam, icoon en kleur van de app. Hierdoor biedt Chrome "App installeren" aan. |
| `sw.js` | Extra bestand 2: de **service worker**. Bewaart alle bestanden in een cache, zodat de app zonder internet opent. |

### De belangrijkste ideeën

- **State en render.** De gegevens staan in variabelen (`sessions`, `plan`, `state`…). Na elke wijziging bewaren we ze en tekenen we het scherm opnieuw met een `render…()`-functie. Dat is hetzelfde principe als in React, maar zonder framework.
- **Vaste id's.** Elke oefening heeft een vaste code (`la1`, `ub3`…). Je kan de naam veranderen zonder dat je geschiedenis verloren gaat. Een vervanger krijgt een eigen code, zoals `la3:leg-press`.
- **Geschatte max.** De grafiek "Geschatte max" gebruikt de formule van Epley: `gewicht × (1 + reps / 30)`. Zo kan je sets met verschillende herhalingen toch vergelijken.

## Online zetten met GitHub Pages

1. Zet deze map in een GitHub-repository.
2. Ga naar **Settings → Pages** en kies bij *Source* **GitHub Actions**.
3. Na een minuutje staat de app op `https://<jouw-gebruikersnaam>.github.io/<repo-naam>/`.

## Installeren op Android

1. Open de link in **Chrome**.
2. Tik op de drie puntjes en kies **App installeren** (of **Toevoegen aan startscherm**).
3. Open de app, ga naar **Schema → Backup terugzetten** en kies je importbestand. Zo komen je eerdere trainingen erin.

## Een update doorvoeren

Pas je een bestand aan, verhoog dan ook `VERSIE` in `sw.js` (bv. `trainingsapp-v2`). Anders blijft je gsm de oude versie uit de cache tonen. Een update verschijnt meestal na één keer openen en weer sluiten.

## Let op

- Je gegevens staan **alleen op je gsm**. Maak geregeld een backup via Schema → Backup maken.
- Wis je de gegevens van Chrome of verwijder je de app, dan zijn je gegevens weg, tenzij je een backup hebt.

## Ideeën voor later

- Synchronisatie tussen toestellen, via een gratis database zoals Supabase
- Een Strava-koppeling. Daarvoor is een klein stukje server nodig, bv. een Cloudflare Worker, om veilig met Strava te praten.
- Voortgangsfoto's

## Werken met staging

Er zijn twee branches, en elke push zet die versie automatisch online (`.github/workflows/deploy.yml`):

| Branch | Adres | Gegevens |
| --- | --- | --- |
| `main` | `/TrainingApplication/` | je echte trainingen |
| `staging` | `/TrainingApplication/staging/` | aparte testdatabase, oranje balk |

Zo werk je:

1. Wijzigingen gaan eerst naar **staging**. Test ze op je gsm via het staging-adres.
2. Is alles goed? Maak op GitHub een **pull request van staging naar main** en merge die. Je echte app krijgt dan de update.

De testversie heeft een eigen database en cache, en kan dus nooit aan je echte trainingen komen. Wil je echte gegevens testen? Zet dan een backup terug in de staging-app.
