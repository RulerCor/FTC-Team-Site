-- All timestamps are instants. Public display dates live in the versioned JSON documents.
CREATE TABLE users (
  id uuid PRIMARY KEY, label text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','active','disabled')),
  roles jsonb NOT NULL, term_end timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE identities (
  issuer text NOT NULL, subject text NOT NULL, user_id uuid NOT NULL REFERENCES users,
  id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (issuer,subject)
);
CREATE INDEX identities_user ON identities(user_id);
CREATE TABLE sessions (
  digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, identity_id uuid REFERENCES identities ON DELETE CASCADE,
  created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE invitations (
  id uuid PRIMARY KEY, digest text NOT NULL UNIQUE, label text NOT NULL, roles jsonb NOT NULL,
  term_end timestamptz, expires_at timestamptz NOT NULL, issuer_id uuid NOT NULL REFERENCES users,
  claimed_by uuid REFERENCES users, revoked boolean NOT NULL DEFAULT false,
  recovery_user uuid REFERENCES users, recovery_issuer text, recovery_subject text,
  claimed_at timestamptz, confirmed_at timestamptz
);
CREATE TABLE login_flows (
  digest text PRIMARY KEY, provider text NOT NULL, verifier text NOT NULL, nonce text NOT NULL,
  guard_digest text NOT NULL, invitation_digest text, bind_session text,
  expires_at timestamptz NOT NULL
);
CREATE TABLE people (
  id uuid PRIMARY KEY, code text NOT NULL UNIQUE, record jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL,
  archived boolean NOT NULL DEFAULT false
);
CREATE TABLE documents (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('site','menu','action','category','page','post','season','profile','resource')),
  person_id uuid UNIQUE REFERENCES people, CHECK ((kind='profile')=(person_id IS NOT NULL)),
  version integer NOT NULL DEFAULT 1, draft integer, released integer,
  online boolean NOT NULL DEFAULT false, locked boolean NOT NULL DEFAULT false,
  review text NOT NULL DEFAULT 'editing' CHECK (review IN ('editing','submitted','returned','none')),
  feedback text, path text, first_publication timestamptz, last_publication timestamptz,
  updated_at timestamptz NOT NULL, updated_by uuid REFERENCES users,
  CHECK (NOT online OR (released IS NOT NULL AND NOT locked))
);
CREATE UNIQUE INDEX one_config ON documents(kind) WHERE kind IN ('site','menu');
CREATE INDEX documents_live ON documents(kind,online);
CREATE TABLE revisions (
  doc_id uuid NOT NULL REFERENCES documents ON DELETE CASCADE, rev integer NOT NULL,
  payload jsonb NOT NULL, author_id uuid REFERENCES users, saved_at timestamptz NOT NULL,
  released_at timestamptz, PRIMARY KEY (doc_id,rev)
);
CREATE TABLE paths (
  path text PRIMARY KEY, doc_id uuid NOT NULL REFERENCES documents ON DELETE CASCADE
);
CREATE INDEX paths_doc ON paths(doc_id);
-- Never infer permission to publish from a roster entry or login. A consent covers ONE revision only.
CREATE TABLE profile_grants (
  doc_id uuid NOT NULL, rev integer NOT NULL, evidence text NOT NULL,
  expires_at timestamptz NOT NULL, approved_by uuid REFERENCES users, revoked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (doc_id,rev), FOREIGN KEY (doc_id,rev) REFERENCES revisions ON DELETE CASCADE
);
CREATE TABLE assets (
  id uuid PRIMARY KEY, filename text NOT NULL, mime text NOT NULL, size_bytes integer NOT NULL,
  sha256 text NOT NULL, media_type text NOT NULL CHECK(media_type IN ('image','file')),
  alt text NOT NULL DEFAULT '', credit text NOT NULL DEFAULT '', season_id uuid REFERENCES documents,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked')),
  scopes jsonb NOT NULL DEFAULT '[]', evidence text, expires_at timestamptz, approved_by uuid REFERENCES users,
  created_at timestamptz NOT NULL, created_by uuid REFERENCES users, version integer NOT NULL DEFAULT 1
);
-- Keep binaries out of metadata queries. The private store participates in the same commit and backup.
CREATE TABLE asset_objects (
  asset_id uuid NOT NULL REFERENCES assets ON DELETE CASCADE,
  variant text NOT NULL CHECK(variant IN ('source','thumb','web')), bytes bytea NOT NULL,
  PRIMARY KEY(asset_id,variant)
);
CREATE TABLE site_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), epoch bigint NOT NULL DEFAULT 0,
  current_season uuid REFERENCES documents, season_version integer NOT NULL DEFAULT 0,
  frozen boolean NOT NULL DEFAULT false, environment text
);
INSERT INTO site_control(singleton) VALUES(true);
CREATE TABLE audit (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, occurred_at timestamptz NOT NULL,
  actor_id uuid REFERENCES users, action text NOT NULL, target text NOT NULL, detail jsonb NOT NULL
);
CREATE INDEX audit_target ON audit(target,seq DESC);
CREATE TABLE commands (
  actor uuid REFERENCES users, key text NOT NULL, fingerprint text NOT NULL,
  result jsonb NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY(actor,key)
);
