const crypto = require('crypto');
const { Pool } = require('pg');

// Everything sits in its own schema, so it cannot touch other tables if the database is ever shared.
const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS careers;
CREATE TABLE IF NOT EXISTS careers.settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS careers.questions (
  id serial PRIMARY KEY, roles text[] NOT NULL, topic text NOT NULL, text text NOT NULL, guide text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  uses int NOT NULL DEFAULT 0, ai_answers jsonb, updated_by text, updated_at timestamptz NOT NULL DEFAULT now());
-- A question shared with a role that does not have its topic: which of that role's topics it counts under, {"site-engineer":"sitework"}
ALTER TABLE careers.questions ADD COLUMN IF NOT EXISTS role_topics jsonb NOT NULL DEFAULT '{}';
-- On the live site: which question on staging this one was copied from (edit/copy.js)
ALTER TABLE careers.questions ADD COLUMN IF NOT EXISTS origin text;
CREATE UNIQUE INDEX IF NOT EXISTS questions_origin ON careers.questions (origin);
CREATE TABLE IF NOT EXISTS careers.applications (
  id serial PRIMARY KEY, ref text UNIQUE NOT NULL, env text NOT NULL, role text NOT NULL, google_sub text NOT NULL,
  email text NOT NULL, google_name text, details jsonb NOT NULL DEFAULT '{}', questions jsonb NOT NULL,
  answers jsonb NOT NULL DEFAULT '{}', typing jsonb NOT NULL DEFAULT '{}', situations jsonb NOT NULL DEFAULT '{}',
  portfolio_by text, portfolio_received boolean NOT NULL DEFAULT false, portfolio_link text, portfolio_note text, ai_use text, ai_note text,
  status text NOT NULL DEFAULT 'draft', checking_at timestamptz, checks int NOT NULL DEFAULT 0,
  alerted_at timestamptz, first_answers jsonb, first_review jsonb, review jsonb, decision text, decided_by text, decided_at timestamptz,
  consent_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz,
  UNIQUE (env, role, google_sub));
-- Out of the main list without a decision; can be brought back
ALTER TABLE careers.applications ADD COLUMN IF NOT EXISTS set_aside boolean NOT NULL DEFAULT false;
-- What the candidate sees on signing in again: null (received), 'shortlist' or 'decline'. Changed only by a director's own press
ALTER TABLE careers.applications ADD COLUMN IF NOT EXISTS told text;
-- Reference numbers, MT-YYMMDDNN: one count a year for the live site and one for staging, which may share a number
CREATE TABLE IF NOT EXISTS careers.counters (env text NOT NULL, year int NOT NULL, n int NOT NULL, PRIMARY KEY (env, year));
ALTER TABLE careers.applications DROP CONSTRAINT IF EXISTS applications_ref_key;
CREATE UNIQUE INDEX IF NOT EXISTS applications_env_ref ON careers.applications (env, ref);
CREATE TABLE IF NOT EXISTS careers.files (
  application_id int NOT NULL REFERENCES careers.applications(id) ON DELETE CASCADE, kind text NOT NULL, mime text NOT NULL,
  data bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (application_id, kind));
`;

async function open(url) {
  const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10000 });
  pool.on('error', e => console.error('apply: database', e.message));
  try {
    await pool.query(SCHEMA);
    // Signs the sign-in cookies. Made once and kept in the database, so there is nothing to set up by hand.
    await pool.query("INSERT INTO careers.settings VALUES ('cookie_secret',$1) ON CONFLICT DO NOTHING", [crypto.randomBytes(32).toString('hex')]);
    const secret = (await pool.query("SELECT value FROM careers.settings WHERE key='cookie_secret'")).rows[0].value;
    return { pool, secret };
  } catch (e) { pool.end().catch(() => {}); throw e; }
}
module.exports = { open };
