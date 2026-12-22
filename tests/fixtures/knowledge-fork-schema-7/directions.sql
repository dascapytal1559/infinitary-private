PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE directions (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    text TEXT NOT NULL,
    origin TEXT NOT NULL,
    revision INTEGER NOT NULL,
    retired INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  , title TEXT, words TEXT);
INSERT INTO directions VALUES('fridays','everywhere',unistr('## Why\u000aNobody is around to watch it.\u000a\u000a| Day | Ships |\u000a| --- | --- |\u000a| Fri | no |'),'captain-turn',2,0,1797000001000,1797000002000,'Ship nothing on Fridays or weekends','no merges on friday please');
INSERT INTO directions VALUES('squash','repo-harbor',unistr('Squash-merge every pull request.\u000aKeep the subject short.'),'captain-turn',1,0,1797000003000,1797000003000,NULL,NULL);
INSERT INTO directions VALUES('quiet','captain','Never post to the team channel before 9 AM.','captain-turn',2,0,1797000004000,1797000005000,'Quiet team channel',NULL);
INSERT INTO directions VALUES('checklist','repo-harbor',unistr('# Release checklist\u000a- run the checks\u000a- tag the build'),'captain-turn',1,0,1797000008000,1797000008000,NULL,NULL);
INSERT INTO directions VALUES('gone','everywhere','**Bold** start, `code`.','captain-turn',2,1,1797000006000,1797000007000,'Old rule','say it');
CREATE TABLE direction_history (
    id TEXT NOT NULL REFERENCES directions(id),
    revision INTEGER NOT NULL,
    text TEXT NOT NULL,
    origin TEXT NOT NULL,
    scope TEXT NOT NULL,
    op TEXT NOT NULL,
    evidence TEXT NOT NULL,
    at INTEGER NOT NULL, title TEXT, words TEXT,
    PRIMARY KEY (id, revision)
  );
INSERT INTO direction_history VALUES('fridays',1,unistr('## Why\u000aNobody is around to watch it.\u000a\u000a## Except\u000a- a fix for something already broken\u000a- a change you approve by name'),'captain-turn','everywhere','publish','Captain asked.',1797000001000,'Ship nothing on Fridays','no merges on friday please');
INSERT INTO direction_history VALUES('fridays',2,unistr('## Why\u000aNobody is around to watch it.\u000a\u000a| Day | Ships |\u000a| --- | --- |\u000a| Fri | no |'),'captain-turn','everywhere','revise','Widened.',1797000002000,'Ship nothing on Fridays or weekends','no merges on friday please');
INSERT INTO direction_history VALUES('squash',1,unistr('Squash-merge every pull request.\u000aKeep the subject short.'),'captain-turn','repo-harbor','publish','Old rule, untitled.',1797000003000,NULL,NULL);
INSERT INTO direction_history VALUES('quiet',1,'Never post to the team channel.','captain-turn','captain','publish','Kept.',1797000004000,'Quiet team channel','don''t spam the channel');
INSERT INTO direction_history VALUES('quiet',2,'Never post to the team channel before 9 AM.','captain-turn','captain','revise','Words cleared.',1797000005000,'Quiet team channel',NULL);
INSERT INTO direction_history VALUES('checklist',1,unistr('# Release checklist\u000a- run the checks\u000a- tag the build'),'captain-turn','repo-harbor','publish','Untitled, opens with a heading.',1797000008000,NULL,NULL);
INSERT INTO direction_history VALUES('gone',1,'**Bold** start, `code`.','captain-turn','everywhere','publish','Kept.',1797000006000,'Old rule','say it');
INSERT INTO direction_history VALUES('gone',2,'**Bold** start, `code`.','captain-turn','everywhere','retire','Ended.',1797000007000,'Old rule','say it');
CREATE TABLE direction_heard (
    id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    heard TEXT,
    PRIMARY KEY (id, revision)
  );
INSERT INTO direction_heard VALUES('fridays',1,'{"from":"turn"}');
INSERT INTO direction_heard VALUES('fridays',2,'{"from":"card","card":"card-x","title":"Weekends too?"}');
INSERT INTO direction_heard VALUES('squash',1,NULL);
INSERT INTO direction_heard VALUES('quiet',1,NULL);
INSERT INTO direction_heard VALUES('quiet',2,NULL);
INSERT INTO direction_heard VALUES('checklist',1,NULL);
INSERT INTO direction_heard VALUES('gone',1,NULL);
INSERT INTO direction_heard VALUES('gone',2,NULL);
CREATE TABLE direction_until (
    id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    task_id TEXT NOT NULL,
    task_key TEXT NOT NULL,
    PRIMARY KEY (id, revision)
  );
INSERT INTO direction_until VALUES('quiet',1,'t1','INF-1');
INSERT INTO direction_until VALUES('quiet',2,'t1','INF-1');
COMMIT;
