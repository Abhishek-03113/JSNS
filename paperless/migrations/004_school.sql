-- School records: profile, classes, staff, class-level attendance and mid-day meal accounts.
-- Everyone listed in school_users can open and edit that school; nobody else can see it.
-- Attendance is kept per class and section only. There is no table of students.

CREATE TABLE IF NOT EXISTS schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  -- Address, contacts, category and the like; fields are defined in src/school/profile.ts.
  profile jsonb NOT NULL DEFAULT '{}',
  facilities jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- By Google account email, so a colleague can be added before they first sign in.
CREATE TABLE IF NOT EXISTS school_users (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, email)
);
CREATE INDEX IF NOT EXISTS school_users_email_idx ON school_users(email);

CREATE TABLE IF NOT EXISTS school_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('headmaster', 'teacher', 'cook', 'other')),
  designation text NOT NULL DEFAULT '',
  responsibilities text NOT NULL DEFAULT '',
  subjects text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

-- One row per class and section; a class without sections has an empty section.
CREATE TABLE IF NOT EXISTS school_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  grade smallint NOT NULL CHECK (grade BETWEEN 1 AND 12),
  section text NOT NULL DEFAULT '',
  enrolled integer NOT NULL CHECK (enrolled >= 0),
  teacher_id uuid,
  -- From this date on the class no longer marks attendance; its records stay.
  closed_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, teacher_id) REFERENCES school_staff(school_id, id) ON DELETE SET NULL (teacher_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_classes_open_idx ON school_classes(school_id, grade, lower(section)) WHERE closed_on IS NULL;
CREATE INDEX IF NOT EXISTS school_classes_teacher_idx ON school_classes(school_id, teacher_id);

CREATE TABLE IF NOT EXISTS class_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL,
  date date NOT NULL,
  -- Strength on that day, kept so later admissions don't change old records.
  enrolled integer NOT NULL,
  present integer NOT NULL CHECK (present >= 0),
  absent integer NOT NULL CHECK (absent >= 0),
  marked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (present + absent = enrolled),
  UNIQUE (class_id, date),
  FOREIGN KEY (school_id, class_id) REFERENCES school_classes(school_id, id)
);
CREATE INDEX IF NOT EXISTS class_attendance_school_date_idx ON class_attendance(school_id, date);
CREATE INDEX IF NOT EXISTS class_attendance_class_idx ON class_attendance(school_id, class_id);
CREATE INDEX IF NOT EXISTS class_attendance_marked_by_idx ON class_attendance(marked_by);

-- Days that differ from the weekly menu: another dish was cooked, or a holiday (no dish).
CREATE TABLE IF NOT EXISTS school_days (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  date date NOT NULL,
  dish text,
  PRIMARY KEY (school_id, date)
);

-- Dishes, quantities, menu and rates, in force from the first of a month until the next row.
CREATE TABLE IF NOT EXISTS meal_norms (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  from_month date NOT NULL CHECK (extract(day FROM from_month) = 1),
  norms jsonb NOT NULL,
  PRIMARY KEY (school_id, from_month)
);

CREATE TABLE IF NOT EXISTS meal_stock_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  class_group text NOT NULL CHECK (class_group IN ('1-5', '6-8')),
  date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('opening', 'received', 'purchased', 'spoiled', 'requested')),
  -- Kilograms by food item.
  quantities jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind NOT IN ('opening', 'requested') OR extract(day FROM date) = 1)
);
CREATE INDEX IF NOT EXISTS meal_stock_entries_school_date_idx ON meal_stock_entries(school_id, date);
-- A month has one opening balance and one request per class group.
CREATE UNIQUE INDEX IF NOT EXISTS meal_stock_entries_monthly_idx ON meal_stock_entries(school_id, class_group, kind, date) WHERE kind IN ('opening', 'requested');

-- Who changed what, with the values before and after.
CREATE TABLE IF NOT EXISTS school_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  user_email text NOT NULL,
  subject text NOT NULL,
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS school_audit_log_school_idx ON school_audit_log(school_id, id DESC);
CREATE INDEX IF NOT EXISTS school_audit_log_user_idx ON school_audit_log(user_id);

ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_norms ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_stock_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_audit_log ENABLE ROW LEVEL SECURITY;
