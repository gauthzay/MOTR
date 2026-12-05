# Déployer MOTR sur Render

Le dossier déployable est `outputs/motr-app`.

1. Publier ce dépôt sur GitHub.
2. Dans Render, créer un **New Web Service** depuis ce dépôt.
3. Render utilisera `outputs/motr-app` comme dossier racine et détectera `render.yaml` :
   - Build command : `npm install`
   - Start command : `npm start`
   - Health check : `/`
4. Pour conserver les comptes, garages et publications, connecter une base de données ou un disque persistant au dossier `outputs/motr-app/data`.

Le serveur écoute le port fourni par `PORT` et l’hôte public `0.0.0.0`.
