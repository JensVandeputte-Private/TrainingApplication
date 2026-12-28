# Supabase

De database achter de app. Alles wat hier staat, is al uitgevoerd op het project `trainingsapp`.

| Tabel | Inhoud | Wie mag wat |
| --- | --- | --- |
| `records` | je trainingen, metingen, cardio, schema (sync) | alleen je eigen rijen |
| `exercises` | 897 oefeningen uit [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (Unlicense) + je eigen oefeningen | iedereen leest de catalogus, eigen oefeningen alleen jij |
| `program_templates` | kant-en-klare schema's (`templates.json`) | iedereen leest |

`templates.json` is de bron van de schema-sjablonen. Na een wijziging worden ze opnieuw ingeladen.
