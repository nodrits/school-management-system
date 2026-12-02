# School Management System

A **school management web app** for principals and teachers — student records, classes and live school data in one place. Vanilla HTML, CSS and JavaScript with a Supabase backend. No build step, no framework.

**Live demo:** https://school-management-system-seven-iota-49.vercel.app

## Features

- **Principal / Teacher modes** — switch roles from the top bar
- **Student records** — class, guardian and class-teacher details
- **Live data** — loads current data from the school database (Supabase)
- **Dark / light / system theme**
- **Mobile-friendly** — bottom tab bar and sheet dialogs on small screens

## Tech stack

- HTML + CSS + JavaScript (no framework)
- Supabase (database)
- Google Fonts (Playfair Display + Plus Jakarta Sans)
- Deployed on Vercel

## Run locally

Serve the folder with any static server, for example:

```bash
npx serve .
```

Then open the local URL in your browser. (Opening `index.html` directly also works, but some browsers block the database connection from `file://`.)

## Note

This build currently has **no login** — it is a demo. Do not use it with real student data until access control is added.

## License

MIT — see [LICENSE](LICENSE).
