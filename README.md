# Trainingslog

Een web-app (PWA) om je trainingen, lichaamsgewicht en cardio bij te houden. Je installeert hem op je Android-gsm via Chrome. Hij werkt offline, en al je gegevens blijven op je toestel.

## Hoe het in elkaar zit

Een PWA is een gewone website met twee extra bestanden. Daardoor kan je hem installeren als een app.

| Bestand | Wat het doet |
| --- | --- |
| `index.html` | De structuur: vier schermen (Vandaag, Training, Voortgang, Schema), de navigatie, de rusttimer en de panelen. Bijna leeg: de inhoud tekent JavaScript erin. |
| `styles.css` | Het uiterlijk, geïnspireerd op het Revolut-ontwerpsysteem uit [awesome-design-md](https://github.com/VoltAgent/awesome-design-md): zwart canvas, pill-knoppen, kobaltviolet accent. De kleuren staan bovenaan als variabelen. |
| `fonts/` | Het lettertype Inter (OFL), mee in de app zodat het offline werkt. |
| `js/app.js` | De logica: wat er gebeurt als je tikt, typt of opslaat. In de kop staat de inhoudstafel. |
| `js/db.js` | De opslag, in **IndexedDB**: een kleine database in je browser. |
| `js/plan.js` | Het standaardschema. Wordt alleen de eerste keer gebruikt. |
| `js/sync.js` | De synchronisatie met Supabase (zie hieronder). |
| `js/vendor/supabase.js` | De Supabase-bibliotheek, vaste versie 2.120.0, mee in de app zodat ze offline werkt. |
| `js/library.js` | De oefeningenbibliotheek en schema-sjablonen (uit Supabase, offline bewaard). |
| `supabase/` | Uitleg over de database en de bron van de schema-sjablonen. |
| `js/logic.js` | De rekenkern: progressie, gemiddeld gewicht, tempo, supersets. Alleen pure functies, zodat ze getest kunnen worden. |
| `tests/` | Automatische tests (zie hieronder). |
| `js/charts.js` | De grafieken, zelf getekend als SVG. Zo is er geen externe bibliotheek nodig. |
| `manifest.webmanifest` | Extra bestand 1: naam, icoon en kleur van de app. Hierdoor biedt Chrome "App installeren" aan. |
| `sw.js` | Extra bestand 2: de **service worker**. Bewaart alle bestanden in een cache, zodat de app zonder internet opent. |

### De belangrijkste ideeën

- **State en render.** De gegevens staan in variabelen (`sessions`, `plan`, `state`…). Na elke wijziging bewaren we ze en tekenen we het scherm opnieuw met een `render…()`-functie. Dat is hetzelfde principe als in React, maar zonder framework.
- **Vaste id's.** Elke oefening heeft een vaste code (`la1`, `ub3`…). Je kan de naam veranderen zonder dat je geschiedenis verloren gaat. Een vervanger krijgt een eigen code, zoals `la3:leg-press`.
- **Geschatte max.** De grafiek "Geschatte max" gebruikt de formule van Epley: `gewicht × (1 + reps / 30)`. Zo kan je sets met verschillende herhalingen toch vergelijken.

## Synchronisatie tussen toestellen (Supabase)

De app werkt **offline first**:

1. Alles gaat eerst naar de lokale database op je toestel. Daardoor is de app snel en werkt hij zonder bereik.
2. Elke wijziging komt in een wachtrij, de *outbox*.
3. Bij een sync stuurt de app eerst de outbox naar de server (**push**). Daarna haalt hij op wat er sinds de vorige keer op de server veranderd is (**pull**), bijvoorbeeld iets dat je op je pc hebt ingevuld.
4. Zijn er twee wijzigingen aan hetzelfde record? Dan wint de laatste.

De sync loopt bij het openen van de app, als het internet terugkomt, elke minuut, en kort na elke wijziging.

**Op de server** staat één tabel, `records`, met één rij per record: `(user_id, env, store, id) → data`.

- `env` is `prod` of `staging`, zodat testgegevens gescheiden blijven.
- **Row Level Security** zorgt dat elke ingelogde gebruiker alleen zijn eigen rijen kan lezen en schrijven.
- Daarom mag de *publishable key* gewoon in de code staan. De geheime *service_role key* hoort nooit in de app.

Wat wordt gesynchroniseerd: trainingen, metingen, stappen en cardio, je schema en je doelgewicht. Een training die je half ingevuld hebt, blijft lokaal tot je hem opslaat.

## Oefeningenbibliotheek en sjablonen

- **897 oefeningen** uit [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense), met foto's van begin- en eindpositie, spiergroepen, materiaal en uitvoering (Engels). Ze staan in de Supabase-tabel `exercises`.
- **Eigen oefeningen** komen in dezelfde tabel, met jouw `owner`. Row Level Security zorgt dat alleen jij ze ziet.
- **5 schema-sjablonen** staan in `program_templates`: Full body 3d, Upper/Lower 4d, PHUL 4d, PPL 3/6d en PPLUL 5d. De bron is `supabase/templates.json`.
- De app bewaart een kopie van beide in de lokale database en vernieuwt die wekelijks. Daardoor werkt de bibliotheek ook offline, met uitzondering van de foto's.
- Elke oefening in je schema kan een `ref` hebben: de id in de bibliotheek. Zo toont de knop **Uitleg** de juiste foto's.

## Automatische tests

Er zijn twee soorten tests:

- **Unit tests** (`tests/unit.test.mjs`) controleren de rekenkern in `js/logic.js`. Bijvoorbeeld: "60 kg × 10 in alle sets bij een doel van 6-10 → voorstel 62,5 kg × 6". Je voert ze uit met `npm test`. Ze draaien in een fractie van een seconde.
- **Browsertests** (`tests/e2e/`) openen de app in een nagebootste Android-gsm en klikken erdoor, zoals jij dat doet: een set afvinken, een superset, een training afronden, gewicht toevoegen. Ze gebruiken verzonnen testgegevens en een nagebootste Supabase (`tests/e2e/fake-supabase.js`), dus geen internet en geen echt account. Je voert ze uit met `npm run test:e2e`.

Lokaal uitvoeren: installeer Node.js, doe één keer `npm install` en daarna `npm run test:all`.

**Op GitHub** draaien beide soorten tests bij elke push en bij elke pull request (`.github/workflows/deploy.yml`). Slagen ze niet, dan wordt er **niets online gezet**: je app blijft op de laatste werkende versie, en je ziet een rood kruisje bij *Actions*.

Een nieuwe functie? Schrijf er een test bij. Zo merk je meteen als een latere wijziging ze kapotmaakt.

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
