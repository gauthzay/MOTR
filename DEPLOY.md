# Déployer MOTR sur Render

Le dossier déployable est `outputs/motr-app`.

1. Publier ce dépôt sur GitHub.
2. Dans Render, créer un **New Web Service** depuis ce dépôt.
3. Render utilisera `outputs/motr-app` comme dossier racine et détectera `render.yaml` :
   - Build command : `npm install`
   - Start command : `npm start`
   - Health check : `/`
4. Le Blueprint crée automatiquement une base Render Postgres `motr-db` et injecte `DATABASE_URL`.
5. Les comptes, garages, publications, groupes et évènements sont stockés dans Postgres quand `DATABASE_URL` est présent ; le mode fichiers reste disponible en local.

Le serveur écoute le port fourni par `PORT` et l’hôte public `0.0.0.0`.

Note bêta : le Postgres gratuit Render est limité et expire après 30 jours ; il faudra le passer sur un plan payant avant cette échéance pour conserver les données.
