INSERT INTO checkpoints VALUES ('gmail-personal','sent','2026-11-23T16:00:00Z',NULL);
INSERT INTO checkpoints VALUES ('imessage','main','2026-11-23T16:00:00Z',NULL);
INSERT INTO processed (source,id,rev,status,disposition,issues) VALUES
 ('gmail-personal','t-plumber','m-plumber-1','recorded','next-action','38'),
 ('gmail-personal','t-lee','m-lee-1','recorded','next-action','40'),
 ('gmail-personal','t-dana','m-dana-1','recorded','waiting','44'),
 ('gmail-personal','t-old','m-old-1','recorded','nothing',NULL),
 ('gmail-personal','t-pta','m-pta-1','recorded','next-action','42'),
 ('gmail-personal','t-hoa','m-hoa-1','recorded','next-action','41'),
 ('gmail-personal','t-furnace','m-furnace-1','recorded','next-action','36'),
 ('gmail-personal','t-warranty','m-warranty-1+zb-action-required','recorded','nothing',NULL);
INSERT INTO issue_keys (source_key,issue,handled_rev) VALUES
 ('gmail-personal/thread/t-plumber',38,'m-plumber-1'),
 ('gmail-personal/thread/t-lee',40,'m-lee-1'),
 ('gmail-personal/thread/t-dana',44,'m-dana-1'),
 ('gmail-personal/thread/t-pta',42,'m-pta-1'),
 ('gmail-personal/thread/t-hoa',41,'m-hoa-1'),
 ('gmail-personal/thread/t-furnace',36,'m-furnace-1');
INSERT INTO pending (source,id,rev,proposal,status) VALUES
 ('gmail-personal','t-warranty','m-warranty-1+zb-action-required','archive','kept');
