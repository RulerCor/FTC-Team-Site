-- Content cannot reclaim a removed person's (possibly identifying) old URL. Store only a digest.
CREATE TABLE retired_paths (digest text PRIMARY KEY);
ALTER TABLE assets ADD COLUMN people_status text NOT NULL DEFAULT 'unknown'
  CHECK (people_status IN ('unknown','none','authorized'));
-- Evidence references are private even when the file itself is public.
CREATE TABLE asset_reviews (
  asset_id uuid NOT NULL REFERENCES assets ON DELETE CASCADE,
  version integer NOT NULL, actor_id uuid REFERENCES users, occurred_at timestamptz NOT NULL,
  scopes jsonb NOT NULL, evidence text NOT NULL, expires_at timestamptz NOT NULL, people_status text NOT NULL,
  PRIMARY KEY(asset_id,version)
);
