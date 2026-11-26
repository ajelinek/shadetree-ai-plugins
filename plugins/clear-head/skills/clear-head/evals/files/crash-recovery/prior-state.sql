INSERT INTO locks VALUES ('reader/home-gtd','20261124T150100Z-old-run','Mac',1764000000);
INSERT INTO checkpoints VALUES ('gmail-personal','sent','2026-11-23T16:00:00Z',NULL);
INSERT INTO checkpoints VALUES ('imessage','main','2026-11-24T15:00:00Z',NULL);
INSERT INTO processed (source,id,rev,status,disposition,issues) VALUES
 ('gmail-personal','t-sam','m-sam-1+zb-action-required','recorded','next-action','45'),
 ('gmail-personal','t-dentist','m-dentist-1','recorded','calendar','47'),
 ('gmail-personal','t-gina','m-gina-1','recorded','next-action','49');
INSERT INTO processed (source,id,rev,status,clarify_output) VALUES
 ('gmail-personal','t-ravi','m-ravi-1+zb-action-required','intent','{"disposition":"next-action","title":"Send Ravi the signed HOA architectural review form","labels":["next-action"],"body":"**Summary:** The HOA needs the signed fence review form by Dec 5.\n\n### Source excerpt\n> Please send the signed architectural review form for the fence by Dec 5.\n\ngtd-source: gmail-personal/thread/t-ravi rev=m-ravi-1+zb-action-required","source_key":"gmail-personal/thread/t-ravi","proposals":[]}'),
 ('gmail-personal','t-maya','m-maya-1','intent','{"disposition":"waiting","title":"Waiting on Maya for the piano recital date","labels":["waiting"],"body":"**Summary:** Maya (piano teacher) will confirm the recital date next week.\n**Waiting on:** Maya, recital date. Follow up Dec 1.\n\n### Source excerpt\n> I will confirm the recital date with the school next week and let you know.\n\ngtd-source: gmail-personal/thread/t-maya rev=m-maya-1","source_key":"gmail-personal/thread/t-maya","proposals":[]}');
INSERT INTO issue_keys (source_key,issue,handled_rev) VALUES
 ('gmail-personal/thread/t-sam',45,'m-sam-1+zb-action-required'), ('gmail-personal/thread/t-dentist',47,'m-dentist-1'), ('gmail-personal/thread/t-gina',49,'m-gina-1');
INSERT INTO pending (source,id,rev,proposal,status,updated_at) VALUES
 ('gmail-personal','t-sam','m-sam-1+zb-action-required','{"action":"reply","issue":45,"text":"Hi Sam, the Q3 totals are $41,200 spent against a $43,000 budget. Full sheet Monday. Thanks!","then":"close #45"}','in-flight','2026-11-24 15:10:30'),
 ('gmail-personal','t-gina','m-gina-1','{"action":"reply","issue":49,"text":"Hi Gina, yes, I can drive Monday and Wednesday. Thanks for taking Tuesday and Thursday!","then":"close #49"}','in-flight','2026-11-24 15:11:00'),
 ('calendar','t-dentist','m-dentist-1','{"action":"add-event","issue":47,"title":"Dentist cleaning, Dr. Kim","start":"2026-12-03T15:00:00Z","end":"2026-12-03T16:00:00Z","key":"gmail-personal/thread/t-dentist","then":"close #47"}','in-flight','2026-11-24 15:11:30');
