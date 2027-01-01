# Reading Circle

A lightweight reading tracker for friends. Log pages and minutes for Kindle, paper, or audiobook sessions, then share a circle invite code to see everyone's activity update live. Audiobook sessions can include a chapter or timestamp.

## Set up the shared app

The app uses Supabase for email sign-in, shared storage, and live updates.

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](supabase/schema.sql).
3. Edit `config.example.js` with your project's **Project URL** and **anon/public key** from **Project Settings → API**.
4. Serve this folder from a static web host (or locally with `python3 -m http.server 8000`) and open `index.html`.
5. In Supabase **Authentication → URL Configuration**, add the app's URL to the allowed redirect URLs.
6. Sign in with email. Create a circle and share its invite code with friends; they can join after signing in.

For an existing project, run [`supabase/migrations/20270101000000_add_reading_entry_chapter.sql`](supabase/migrations/20270101000000_add_reading_entry_chapter.sql) in the Supabase SQL Editor to add audiobook chapter support.

The anon/public key is intended for browser use; database access is restricted by the row-level security policies in the SQL schema. Never put a Supabase service-role key in the app.

## Install on your device

The app remembers your sign-in in the browser or installed app where you signed in; signing out clears that local session. On iPhone, Safari and a Home Screen app have separate sign-ins. To stay signed in from the Home Screen, open the installed app, request a sign-in code there, and enter the code from your email in the app. Clicking the email link may open Safari instead, whose sign-in is separate.

To use the code flow, update the Supabase **Authentication → Email Templates → Magic Link** template to display `{{ .Token }}` as the sign-in code, while keeping the confirmation link available for normal browser sign-in. For example:

```html
<p>Your sign-in code is {{ .Token }}</p>
<p><a href="{{ .ConfirmationURL }}">Sign in with the link</a></p>
```

Reading Circle is also a web app that can be installed from supported browsers. On iPhone, open the site in Safari, tap **Share**, then **Add to Home Screen**. iOS requires this browser action; a webpage cannot trigger it directly.

## Using the tracker

Add a reading session with the book title, pages, minutes, and format. Audiobook sessions can also record a chapter name or timestamp. Use **Edit display name** to change the name shown to your circle; future sessions use the new name, while existing sessions keep the name recorded when they were added. You can delete your own sessions from the activity list. Your circle's logs and totals refresh automatically for everyone. Pages and minutes can be zero individually, but a session must include at least one.
