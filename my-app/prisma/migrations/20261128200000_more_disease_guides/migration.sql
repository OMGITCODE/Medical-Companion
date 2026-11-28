-- General food guidance for the remaining conditions offered in the app. Read out by the phone agent;
-- kept conservative and general. Specific limits are always left to the clinician.
UPDATE "DiseaseGuide"
SET "diet" = 'Limit sweets, sugary drinks and foods high in added sugar. Choose water instead of soda or juice.',
    "aliases" = ARRAY['diabetes','diabetic','diabities','type 1 diabetes','type 2 diabetes','blood sugar']
WHERE "condition" = 'Diabetes';

INSERT INTO "DiseaseGuide" ("condition","aliases","diet","source") VALUES
('High Cholesterol',
 ARRAY['high cholesterol','cholesterol','hypercholesterolemia','high ldl'],
 'Limit foods high in saturated fat, such as deep-fried snacks, butter, ghee, cream, full-fat dairy and fatty meat, and avoid trans fats. Limit sweets and foods with added sugar. Choose vegetables, fruits, whole grains, beans, lentils and nuts.',
 'National Heart, Lung, and Blood Institute, Heart-Healthy Eating'),
('Heart Disease',
 ARRAY['heart disease','heart problem','heart condition','coronary artery disease','cardiac'],
 'Limit saturated and trans fats from fried and processed foods, and limit salt and added sugar. Choose vegetables, fruits, whole grains, lentils and fish. Ask your clinician about salt or fluid limits.',
 'National Heart, Lung, and Blood Institute, Heart-Healthy Eating'),
('Kidney Disease',
 ARRAY['kidney disease','chronic kidney disease','ckd','kidney problem'],
 'Limit salt and salty or processed foods. Ask your clinician or a dietitian how much protein, potassium, phosphorus and fluid are right for you, because these limits depend on your kidney function.',
 'National Institute of Diabetes and Digestive and Kidney Diseases, Eating Right for Chronic Kidney Disease'),
('Asthma',
 ARRAY['asthma','asthmatic'],
 'There is no single diet for asthma. Avoid any food you are allergic to or that triggers your symptoms, and tell your clinician if a food seems to affect your breathing.',
 'General guidance; confirm with your clinician'),
('Thyroid',
 ARRAY['thyroid','hypothyroidism','hyperthyroidism','thyroid problem'],
 'There is no general food rule for thyroid conditions. Ask your clinician whether to take your thyroid medicine apart from food, calcium or iron, and whether you need to limit iodine.',
 'General guidance; confirm with your clinician')
ON CONFLICT ("condition") DO NOTHING;
