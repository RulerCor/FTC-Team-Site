-- Only an operator may clear quarantine; the last review must see the latest denials.
ALTER TABLE site_control ADD COLUMN restore_checkpoint uuid;
