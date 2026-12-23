# Gradify

Academic management system for students, lecturers, courses, enrollments and results.

- Frontend: HTML, CSS and JavaScript
- Backend: Python (Flask)
- Database: TiDB Cloud
- Hosting: Vercel

## Environment variables

| Name | Value |
|---|---|
| `SECRET_KEY` | A long random string |
| `TIDB_HOST` | TiDB host |
| `TIDB_PORT` | `4000` |
| `TIDB_USER` | TiDB user |
| `TIDB_PASSWORD` | TiDB password |
| `TIDB_DATABASE` | `gradify` |

Never commit these values. Add them in the Vercel project settings.
