-- Demo per-species dosing presets (used by db:reset; safe to re-run).
-- EXAMPLE values for the demo only — every clinic must set doses from its own protocol / formulary.
-- No rabbit row for amoxicillin on purpose: oral penicillins are unsafe in rabbits, so the OPD will not calculate it.
INSERT INTO medicine_dose_presets (clinic_id, medicine_id, species, dose_mg_per_kg, max_dose_mg, route, frequency, timing, duration_days, note)
SELECT m.clinic_id, m.medicine_id, d.species, d.mgkg, d.maxmg, 'PO', d.freq, d.timing, d.days, d.note
  FROM (VALUES
    ('MED-AMX250', 'dog',    10,   500, 'BID', 'AFTER_MEAL', 7, NULL),
    ('MED-AMX250', 'cat',    10,   NULL,'BID', 'AFTER_MEAL', 7, NULL),
    ('MED-MTZ200', 'dog',    15,   500, 'BID', 'AFTER_MEAL', 5, NULL),
    ('MED-MTZ200', 'cat',    10,   NULL,'BID', 'AFTER_MEAL', 5, 'ยารสขม บดผสมอาหารได้'),
    ('MED-MLX1',   'dog',    0.1,  NULL,'SID', 'WITH_MEAL',  5, 'ให้พร้อมอาหาร หยุดยาถ้าอาเจียน/ถ่ายดำ'),
    ('MED-MLX1',   'cat',    0.05, NULL,'SID', 'WITH_MEAL',  3, 'ให้พร้อมอาหาร หยุดยาถ้าอาเจียน/ไม่กินอาหาร'),
    ('MED-MLX1',   'rabbit', 0.3,  NULL,'SID', 'ANY',        5, NULL),
    ('MED-PRED5',  'dog',    0.5,  NULL,'SID', 'AFTER_MEAL', 5, 'ห้ามหยุดยาเองก่อนกำหนด'),
    ('MED-PRED5',  'cat',    1,    NULL,'SID', 'AFTER_MEAL', 5, 'ห้ามหยุดยาเองก่อนกำหนด')
  ) AS d(code, species, mgkg, maxmg, freq, timing, days, note)
  JOIN medicines m ON m.code = d.code
ON CONFLICT (clinic_id, medicine_id, species) DO UPDATE SET dose_mg_per_kg = EXCLUDED.dose_mg_per_kg, max_dose_mg = EXCLUDED.max_dose_mg,
  route = EXCLUDED.route, frequency = EXCLUDED.frequency, timing = EXCLUDED.timing, duration_days = EXCLUDED.duration_days, note = EXCLUDED.note;
