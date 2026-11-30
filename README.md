# Swim Schedule

Qui nage quand ? Swim Schedule lit le programme PDF d'une compétition de natation et
permet de retrouver en quelques secondes les départs d'un nageur ou de tout un club,
avec une heure estimée pour chaque série.

L'application est une page web installable (PWA) : elle fonctionne sur téléphone, y
compris sans connexion au bord du bassin. Les PDF sont lus **sur l'appareil** ; aucun
document ni aucun nom n'est envoyé sur Internet.

## Fonctionnalités

- **Import** d'un ou plusieurs PDF (bouton, glisser-déposer, ou « Partager » vers
  l'application sur Android). Plusieurs PDF d'une même compétition — un par épreuve
  ou par journée — sont fusionnés ; ré-importer une version plus récente la remplace.
  Sur iPhone, il faut d'abord enregistrer le PDF dans l'app Fichiers ; l'application
  affiche la marche à suivre.
- **Recherche** par nageur ou par club, insensible aux accents, à la casse et à
  l'ordre des mots (« ines van den berg », « BERG Inès »…). La liste des clubs du
  document est proposée tant que rien n'est saisi.
- **Suivis** : un nageur (☆) ou un club suivi est retenu pour toutes les compétitions
  importées ensuite. L'onglet *Suivis* montre leurs départs dans l'ordre
  chronologique, avec le prochain départ mis en avant le jour même.
- **Programme** complet, épreuve par épreuve et série par série.
- **Heures estimées** de chaque série (voir ci-dessous) et **recalage en direct**.
- **Partage par lien** : celui qui a importé le programme peut créer un lien ; les
  autres l'ouvrent et voient la compétition sans passer par le PDF (voir plus bas).
- **Démonstration** : une courte vidéo, découpée en chapitres, montre les fonctions
  sur une compétition inventée (écran d'accueil et réglages).
- Interface en français, néerlandais et anglais ; thème clair ou sombre selon l'appareil.
- Les réglages indiquent la version installée ; l'application signale quand une
  nouvelle version est prête.

## Documents pris en charge

Les exports **Splash Meet Manager** (le logiciel utilisé par la plupart des clubs
belges et néerlandais, et par swimrankings.net), en français, néerlandais ou anglais :

- listes de départ (« Liste des séries », « Startlijst », « Start list ») avec
  séries et couloirs, y compris les relais imprimés sur deux colonnes ;
- listes d'inscriptions (« Inschrijflijst », « Entry list »), où les séries ne sont
  pas encore attribuées : seule l'heure de l'épreuve est alors indiquée.

Le PDF doit contenir du texte : un document scanné (image) ne peut pas être lu.
Les colonnes varient d'un organisateur à l'autre (année de naissance, nation, code
du club, « CLUB/licence/année »…) ; le parseur les reconnaît par leur contenu.

## Comment les heures sont estimées

1. L'heure imprimée de chaque épreuve sert de référence (affichée sans « ≈ »).
2. La durée d'une série est le temps d'engagement le plus lent de la série, plus un
   temps de rotation (60 s par défaut, réglable). Un nageur sans temps (« NT ») est
   supposé un peu plus lent que le plus lent de l'épreuve.
3. Entre deux horaires imprimés, les séries sont réparties proportionnellement à
   leur durée. Si l'écart est trop grand, il est traité comme une pause.
4. Sans horaire imprimé, les épreuves sont enchaînées ; si le document ne donne
   aucune heure pour une journée, l'application demande l'heure du premier départ.
5. **Recalage** : dans le détail d'une série, « Elle démarre maintenant » (ou une
   heure saisie) décale tous les départs suivants de la journée. Une pause absorbe
   le retard.

Ce sont des estimations : elles ne remplacent pas les annonces du bord du bassin.

## Partage par lien

Le partage évite à chacun d'importer le PDF. Il fonctionne sans serveur propre :

- la compétition est compressée puis chiffrée sur l'appareil de celui qui partage ;
- le fichier chiffré est déposé dans un dépôt GitHub public, distinct de celui-ci
  (`vamadou/swim-schedule-data` par défaut, modifiable avec la variable
  `VITE_SHARE_REPO` au moment du build) ;
- le lien contient le nom du fichier et la clé, après le `#` : cette partie reste dans
  le navigateur et n'est envoyée à aucun serveur. Qui a le lien peut lire la
  compétition ; le dépôt seul ne révèle rien.

La création de liens est réservée à celui qui gère l'application : la section
correspondante des réglages est masquée, et apparaît (ou disparaît) quand on touche cinq
fois de suite la ligne de version, en bas des réglages.

Pour créer des liens, il faut un jeton d'accès GitHub autorisé à écrire dans ce dépôt,
et dans celui-là seulement (jeton « fine-grained », permission *Contents* en lecture et
écriture). Il se saisit une fois dans les réglages et reste sur l'appareil. Ouvrir un
lien ne demande ni compte ni jeton.

À savoir :

- un fichier partagé reste dans l'historique du dépôt de données, même supprimé : un
  lien reste donc valable tant que ce dépôt existe ;
- sur iPhone, un lien touché dans une messagerie s'ouvre dans Safari, pas dans
  l'application installée sur l'écran d'accueil ; celle-ci propose de coller le lien.

## Version aux couleurs d'un club

Un club peut avoir sa propre adresse (`…/klsvz/` pour KLSVZ). C'est la même application,
avec les mêmes données et les mêmes mises à jour ; seuls changent :

- la couleur principale, le nom du club à l'accueil et dans l'en-tête ;
- le nom et l'icône de l'application installée sur l'écran d'accueil ;
- le club, suivi d'office à la première visite (on peut ensuite le retirer) ;
- la langue par défaut quand l'appareil n'en demande aucune des trois.

Pour ajouter un club : une entrée dans `src/brand.ts`, sa palette dans `src/styles.css`,
une page `<club>/index.html` déclarée dans `vite.config.ts`, et son manifeste et ses
icônes dans `public/<club>/`. Tant que le club n'a pas adopté l'application, la page
indique qu'elle n'est pas officielle (`official: false`).

## Développement

```sh
npm install
npm run dev        # serveur de développement
npm test           # tests unitaires (parseur, estimation, recherche)
npm run build      # vérification des types + build de production dans dist/
npm run preview    # sert dist/ (service worker inclus)
```

Organisation du code :

| Dossier | Rôle |
| --- | --- |
| `src/parser` | Texte positionné du PDF (pdf.js) → épreuves, séries, nageurs |
| `src/timing` | Estimation des heures de départ et recalage |
| `src/search.ts` | Recherche et favoris |
| `src/share.ts` | Partage d'une compétition par lien chiffré |
| `src/brand.ts`, `klsvz/` | Version aux couleurs d'un club |
| `src/ui` | Interface (Preact) |
| `src/sw.js` | Service worker : hors ligne et réception des PDF partagés |
| `scripts/help-video` | Enregistrement de la vidéo de démonstration |
| `tests` | Tests, avec des programmes fictifs dans `tests/fixtures` |

La vidéo de démonstration (`public/help/`) est enregistrée automatiquement à partir de
l'application réelle et d'une compétition entièrement inventée. Après un changement
d'interface, `npm run guide` la régénère dans les trois langues ; il faut Playwright
(avec Chromium) et ffmpeg sur la machine. Les légendes ne sont pas incrustées dans la
vidéo : ce sont des textes de l'application (`src/i18n.ts`), synchronisés par
`src/ui/guide.json`.

Les vrais programmes contiennent des données personnelles, souvent de mineurs : ils
ne doivent pas être ajoutés au dépôt (`*.pdf` est ignoré par git). Pour vérifier le
parseur sur des PDF réels gardés hors du dépôt :

```sh
SAMPLES_DIR=/chemin/vers/les/pdf npx vitest run tests/real-samples.test.ts --silent=false
```

## Mise en ligne

`dist/` est un site statique, hébergeable n'importe où en HTTPS. Le workflow
`.github/workflows/deploy.yml` le publie sur GitHub Pages à chaque push sur `main`,
une fois Pages activé dans *Settings → Pages → Source : GitHub Actions*.
