ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL, ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "Medication" ADD COLUMN "indication" TEXT;
CREATE TABLE "IvrCredential" (
  "profileId" TEXT PRIMARY KEY REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "hash" TEXT NOT NULL,
  "failures" INTEGER NOT NULL DEFAULT 0,
  "windowEnd" TIMESTAMP(3)
);
CREATE TABLE "DiseaseGuide" (
  "condition" TEXT PRIMARY KEY,
  "aliases" TEXT[] NOT NULL,
  "diet" TEXT NOT NULL,
  "source" TEXT NOT NULL
);
INSERT INTO "DiseaseGuide" ("condition","aliases","diet","source") VALUES
('Diabetes',ARRAY['diabetes','diabetic','diabities','type 1 diabetes','type 2 diabetes'],'Limit sugary drinks and foods high in added sugar. Choose water instead of soda or juice.','National Institute of Diabetes and Digestive and Kidney Diseases, Diabetes Diet, Eating, and Physical Activity'),
('Hypertension',ARRAY['hypertension','high blood pressure'],'Limit sodium from salty and processed foods.','National Heart, Lung, and Blood Institute, DASH Eating Plan');
