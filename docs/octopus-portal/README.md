# Octopus documentation mirror

This directory is generated from http://192.168.10.13/docs/. Credentials are never stored.

Refresh from the repository root:

```powershell
+$env:OCTOPUS_DOCS_URL='http://your-octopus-host/docs/'
+$env:OCTOPUS_DOCS_USER='your-user'
+$env:OCTOPUS_DOCS_PASSWORD='your-password'
+npm run docs:mirror
+npm run docs:check
+```

Serve locally:

```powershell
+npm run docs:serve
+```

Then open http://127.0.0.1:4174/. The server also maps /docs/ URLs for compatibility with the original portal.
