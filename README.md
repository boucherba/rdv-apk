# RDV — Grand Line V2.3 pour Android et GitHub Pages

**Un seul projet, deux versions de la même interface.** L'application Android s'appelle **RDV** et le workflow GitHub Actions produit un fichier installable nommé exactement **rdv.apk**. L'icône originale générée pour ce projet est inspirée de l'aventure pirate de One Piece (chapeau de paille et boussole).

La version Android embarque les fichiers GitHub Pages, donc l'agenda fonctionne hors connexion. Internet reste nécessaire pour ouvrir les liens externes et afficher Google Maps. Il n'y a pas de serveur ni de synchronisation automatique.

## Nouveauté V2.3 : lien de l’image

Dans le formulaire, le champ **Lien de l’image (facultatif)** remplace l’envoi d’un fichier. Colle une adresse HTTPS qui affiche directement une image (par exemple `https://exemple.fr/image.jpg`). Tu peux ouvrir cette image depuis la fiche, et si le serveur empêche l’affichage direct, le bouton **Ouvrir le lien de l’image** reste disponible.

Le lien est enregistré dans la sauvegarde JSON version 2 : il fonctionne indifféremment sur PC et Android lorsque l’image est accessible en ligne. L’image distante n’est pas téléchargée dans la sauvegarde ; Internet est nécessaire. Un lien protégé, temporaire ou expiré peut ne plus fonctionner. Les anciennes images intégrées sont conservées et restent lisibles ; tu peux les retirer ou les remplacer par un lien HTTPS.

## Nouveautés V2.2 : compte à rebours et filtres précis

- Horloge Europe/Paris en direct, avec les secondes, même si le téléphone ou le PC est dans un autre fuseau.
- Compte à rebours global jusqu'au prochain rendez-vous dont l'heure de début est connue. S'il n'y en a pas mais qu'un RDV est en cours avec une heure de fin, le compteur indique sa fin.
- Compte à rebours individuel dans l'agenda et sur la fiche détaillée : début à venir ou fin d'un rendez-vous en cours. Les états se mettent à jour automatiquement.
- Filtres combinables : aujourd'hui, demain, 7 prochains jours, dates personnalisées, état (à venir, en cours, passé ou sans horaire), heures de début et recherche. Tri par priorité ou date/heure.
- Le bouton **Autour de maintenant** prend l'heure actuelle de Paris, arrondie à l'heure inférieure, puis sélectionne aujourd'hui de 1 heure avant à 2 heures après (bornes limitées à 00h00–23h59). Par exemple à **15h19**, il applique **14h00–17h00**. La plage choisie reste fixe tant que tu ne modifies pas les heures ou ne recliques pas sur le bouton.
- Pour régler une plage manuellement, choisis **Aujourd'hui** dans Période, **Tous les états** si tu veux aussi voir les RDV déjà passés, renseigne **14:00** et **17:00**. Par défaut, les heures de début sont comparées avec bornes incluses. Coche **Inclure aussi les rendez-vous qui chevauchent la plage** pour inclure par exemple un RDV 13h30–14h15. Un RDV sans heure n'est pas inclus dans une recherche par heure.
- Un RDV sans heure de fin dont le début est atteint est marqué **Début passé**, sans supposer qu'il est terminé. Son compte à rebours s'arrête au début. Les horloges utilisent l'heure de Paris et les décalages été/hiver.
- **Réinitialiser** efface seulement les filtres (pas les rendez-vous). La sauvegarde JSON reste au format version 2 : tes anciens fichiers et tes données locales sont compatibles.

## 1. Mettre le ZIP dans ton dépôt GitHub

1. Décompresse ce ZIP.
2. Si tu as déjà des RDV : exporte d'abord une sauvegarde JSON depuis ton site actuel. Si tu as personnalisé le fichier publié `rdv-data.js`, conserve-en une copie.
3. Copie **le contenu** du dossier décompressé à la racine de ton dépôt GitHub (par exemple `rdv`). Ne copie pas un dossier parent intermédiaire. Garde impérativement le dossier caché **.github/workflows/** et le dossier **android/**.
4. Si tu souhaites conserver tes données publiques personnalisées, remets ton propre `rdv-data.js`. Les données privées restent uniquement dans ton JSON.
5. Fais un commit vers `main` (ou `master`) et pousse-le sur GitHub.

GitHub Desktop est pratique : ouvre ton dépôt cloné, copie les fichiers dedans, puis **Commit to main → Push origin**. Vérifie que le fichier `.github/workflows/build-rdv.yml` apparaît bien dans ton dépôt après le push.

## 2. Télécharger ton fichier Android

1. Ouvre ton dépôt sur GitHub, puis l'onglet **Actions**.
2. Sélectionne **Compiler RDV Android**.
3. Le workflow se lance automatiquement à chaque push vers `main` ou `master`. Tu peux aussi cliquer sur **Run workflow** et sélectionner la branche.
4. Attends que l'exécution soit verte.
5. Ouvre cette exécution puis descends à **Artifacts**.
6. Télécharge l'artefact **rdv** (GitHub le livre dans un ZIP). Décompresse-le : il contient **rdv.apk**.

Le workflow installe Java 17, Gradle 8.9 et Android SDK 35, exécute les tests de sauvegarde, compile un APK signé de développement, vérifie sa signature et vérifie que les ressources web embarquées sont strictement les mêmes que celles du site.

Sur ton téléphone Android, ouvre le fichier téléchargé et autorise l'installation depuis cette source uniquement si tu reconnais ton propre APK. L'icône **RDV** apparaît sur l'écran des applications. Android 6.0 ou supérieur est prévu ; garde **Android System WebView** à jour, notamment pour l'export natif. Aucun compte n'est nécessaire dans l'application.

## 3. Publier ou conserver ton GitHub Pages

Les fichiers du site sont déjà à la racine de ce dépôt. Si tu utilises le déploiement depuis une branche, choisis **Settings → Pages → Deploy from a branch → main → / (root)** (ou ta branche `master` si c'est celle que tu utilises). Garde `.nojekyll`.

Tu peux également ouvrir `index.html` sur ton PC. Selon les réglages du navigateur, les fichiers locaux peuvent avoir des particularités de stockage. GitHub Pages utilise une origine HTTPS stable. Si Python est déjà installé, tu peux aussi exécuter `python -m http.server 8000` (ou `py -m http.server 8000` sur Windows) depuis la racine et ouvrir `http://localhost:8000`.

### Une source de vérité

- `index.html`, `style.css`, `app.js`, `rdv-data.js`, `assets/` : site web.
- `android/` : petite application Android qui emploie les mêmes fichiers, sans duplication manuelle.
- `.github/workflows/build-rdv.yml` : compilation Android.
- `tests/` : vérifications de compatibilité des fichiers et des sauvegardes.

À chaque compilation, Gradle recopie automatiquement les fichiers web dans l'APK. Tu n'as pas besoin de mettre à jour deux interfaces. Pour publier une nouvelle version de l'interface ou des données de départ, fais un commit sur GitHub et récupère le nouvel APK.

## 4. Utiliser le même JSON sur PC et téléphone

### PC → mobile

1. Dans ton site sur PC, clique sur **Gérer les données → Exporter JSON**.
2. Transfère `mes-rdv-sauvegarde.json` sur ton téléphone (USB, dossier partagé, etc.).
3. Dans l'application RDV, clique sur **Gérer les données → Importer JSON**.
4. Choisis ce fichier dans le sélecteur Android et confirme le remplacement de la liste.

### Mobile → PC

1. Dans RDV, clique sur **Gérer les données → Exporter JSON**.
2. Android ouvre son sélecteur d'enregistrement. Choisis un dossier, par exemple Téléchargements.
3. Transfère le fichier `mes-rdv-sauvegarde.json` sur ton ordinateur.
4. Sur ton site PC, clique sur **Gérer les données → Importer JSON**, choisis le fichier et confirme.

Les deux versions utilisent le même format JSON version 2 : titres, dates, heures, lieux, adresses, liens, notes et images. Les nouveaux liens HTTPS d’images sont enregistrés dans le fichier JSON, pas les images distantes elles-mêmes. L'image du premier RDV est embarquée automatiquement, y compris si tu importes un ancien JSON issu de la V2 qui contenait son chemin relatif.

L'import **remplace** la liste de rendez-vous : fais une sauvegarde de la liste existante au préalable. Ce n'est pas une fusion ni une synchronisation en temps réel. Les données restent dans le stockage local du navigateur ou de l'application ; ne supprime pas l'application sans exporter tes rendez-vous.

### Mettre à jour la liste visible sur GitHub Pages

Dans le site ou l'application Android : **Gérer les données → Exporter pour GitHub**. Remplace `rdv-data.js` dans le dépôt et fais un commit. Les nouveaux visiteurs et les APK compilés ensuite auront cette liste par défaut.

Si un appareil a déjà des modifications locales, celles-ci restent prioritaires. Pour revenir à la nouvelle liste de départ, fais une sauvegarde puis clique sur **Réinitialiser**.

## 5. Important pour les mises à jour APK : la signature

Sans configuration particulière, le workflow produit un APK de développement installable, signé avec la clé de debug du runner. Cette clé peut changer entre deux exécutions. Android peut alors refuser une mise à jour par-dessus l'ancienne version. **Exporte systématiquement ton JSON avant toute désinstallation.** Réinstalle la nouvelle version et importe-le.

Pour installer les futures versions par-dessus la précédente sans désinstaller, configure une **signature permanente** avant ta première installation :

1. Sur ton PC équipé du JDK, crée une clé personnelle, par exemple avec :
   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore rdv-signing.jks -alias rdv -keyalg RSA -keysize 2048 -validity 10000
   ```
   Garde ce fichier et son mot de passe dans un endroit privé (ne les ajoute jamais au dépôt).
2. Convertis localement le fichier en Base64 :
   - PowerShell Windows : `[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\rdv-signing.jks)))`
   - Linux/macOS : `base64 < rdv-signing.jks | tr -d '\n'`
3. Dans ton dépôt, ouvre **Settings → Secrets and variables → Actions → New repository secret**. Crée les quatre secrets suivants :
   - `RDV_KEYSTORE_BASE64` : contenu Base64 de la clé
   - `RDV_KEYSTORE_PASSWORD` : mot de passe de la clé
   - `RDV_KEY_ALIAS` : `rdv`
   - `RDV_KEY_PASSWORD` : mot de passe de la clé (pour PKCS12, utilise le même)
4. Relance **Compiler RDV Android**. Le workflow utilise cette clé en privé. Conserve-la pour toutes les versions futures.

L'identifiant de l'application est `fr.grandline.rdv`. Le code de version augmente automatiquement avec les exécutions du workflow. La clé de signature n'est ni fournie dans ce ZIP ni publiée dans l'APK.

## 6. Confidentialité

Les RDV personnels ne sont pas envoyés vers GitHub quand tu les ajoutes dans l'application. L'APK utilise le stockage local Android et l'export JSON passe par le sélecteur de fichiers natif, sans demander d'autorisation d'accès général au stockage.

**GitHub Pages est public.** Ne mets jamais d'informations privées, d'adresses personnelles, de données de santé ou de liens de réunion confidentiels dans `rdv-data.js`, dans le dépôt ou dans un artefact APK destiné à être partagé. Le stockage local et le fichier JSON ne sont pas des coffres chiffrés. Conserve tes sauvegardes sur un support privé.

Le premier RDV est toujours le tirage au sort JobTeaser × Studapart du 28 mars 2024 (live Instagram, heure inconnue), issu de ton image. Le lien du live n'était pas visible ; la fiche utilise le profil Instagram. Les anciens rendez-vous sensibles de la V1 n'ont pas été réintégrés.

## Vérification

Les tests de logique effectués sur le JavaScript couvrent le parcours PC → Android → PC, les anciennes sauvegardes V2, les images portables, les adresses/cartes, les liens, l'export GitHub et le stockage. Le workflow réalise la compilation et la vérification effective de l'APK sur GitHub Actions. Un test d'installation sur ton téléphone reste nécessaire après la première compilation.

### Mise à jour du dépôt rdv-apk

Copie le contenu de cette archive à la racine du dépôt **https://github.com/boucherba/rdv-apk**, en conservant ton fichier `rdv-data.js` si tu l'as personnalisé depuis l'export. Fais un commit vers main. L'action **Compiler RDV Android** démarre et publie l'artefact rdv contenant `rdv.apk`. Exporte toujours ton JSON avant de désinstaller une ancienne APK si les signatures sont différentes.
