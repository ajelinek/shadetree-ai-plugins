INSERT INTO processed (source,id,rev,status,disposition,issues) VALUES
 ('gmail-personal','t-sam','m-sam-1+zb-action-required','recorded','next-action','45'),
 ('gmail-personal','t-plumber','m-plumber-1','recorded','next-action','38'),
 ('gmail-personal','t-lunch','m-lunch-1+zb-action-required','recorded','nothing',NULL),
 ('gmail-personal','t-receipt','m-receipt-1+zb-action-required','recorded','nothing',NULL),
 ('gmail-personal','t-gutter','m-gutter-1','recorded','next-action','39'),
 ('gmail-personal','t-dentist','m-dentist-1','recorded','calendar','47'),
 ('imessage','im-jordan-1','im-jordan-1','recorded','next-action','48');
INSERT INTO issue_keys (source_key,issue,handled_rev) VALUES
 ('gmail-personal/thread/t-sam',45,'m-sam-1+zb-action-required'), ('gmail-personal/thread/t-plumber',38,'m-plumber-1'),
 ('gmail-personal/thread/t-gutter',39,'m-gutter-1'), ('gmail-personal/thread/t-dentist',47,'m-dentist-1'),
 ('imessage/message/im-jordan-1',48,'im-jordan-1');
INSERT INTO pending (source,id,rev,proposal,status) VALUES
 ('gmail-personal','t-sam','m-sam-1+zb-action-required','{"action":"reply","issue":45,"text":"Hi Sam, the Q3 totals are $41,200 spent against a $43,000 budget. I will send the full sheet Friday. Thanks!","then":"close #45"}','pending'),
 ('gmail-personal','t-plumber','m-plumber-1','archive','pending'),
 ('gmail-personal','t-lunch','m-lunch-1+zb-action-required','archive','pending'),
 ('gmail-personal','t-receipt','m-receipt-1+zb-action-required','archive','pending'),
 ('gmail-personal','t-gutter','m-gutter-1','archive','pending'),
 ('calendar','t-dentist','m-dentist-1','{"action":"add-event","issue":47,"title":"Dentist cleaning, Dr. Kim","start":"2026-12-03T15:00:00Z","end":"2026-12-03T16:00:00Z","key":"gmail-personal/thread/t-dentist","then":"close #47"}','pending'),
 ('imessage','im-jordan-1','im-jordan-1','{"action":"reply","issue":48,"to":"Jordan Reader","text":"Yes, I will grab it tomorrow after work."}','pending');
