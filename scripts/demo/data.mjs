// The promo demo dataset: one coach (the dev project's existing coach) and eight fictional clients from the
// UAE, Australia and New Zealand across Starter, Pro and Elite. Every date is worked out from DEMO_TODAY
// (default 2027-01-14), so the portal looks current on that day. All people are invented; profile emails
// use the reserved .invalid domain. No photographs of people are created: progress is shown through
// measurements, check-ins and activity. Hamad writes in Arabic: that text is a DRAFT translation.
import {addDays,monday,weekday,at,random,DEMO_TAG} from './guard.mjs';

export const COACH_TZ='Asia/Dubai';
const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const offsetOf=day=>DAYS.indexOf(day);

// --- The eight clients ---------------------------------------------------------------------------------
// start: Monday this many weeks before the week of DEMO_TODAY. weight: [start, today, goal].
export const PEOPLE=[
 {key:'layla',username:'demo-layla',name:'Layla Al Mansoori',sex:'Female',age:31,height:165,email:'layla.almansoori@example.invalid',
  location:'Dubai, United Arab Emirates',country:'AE',tz:'Asia/Dubai',occupation:'Marketing manager',activity_level:'Lightly active',
  goal:'Lose 6 kg and get stronger in the gym',preferences:'Mediterranean-style meals. Loves eggs, Greek yogurt and grilled fish. Meal-preps on Saturdays.',
  allergies:'None known',limitations:'Lower back gets tight after long flights. Keep hinge volume moderate in travel weeks.',
  package:'coaching',start:10,weeks:12,checkin:'Wednesday',weight:[74.0,68.9,68],
  program:{from:'studio_upper_lower_growth',name:'Layla · Upper / Lower Strength',notes:'Four sessions a week. Finish each working set with about two reps in reserve. Add load when you reach the top of the rep range on every set.'},
  nutrition:{from:'studio_nutrition_mediterranean',name:'Layla · Mediterranean Plan'},cardio:'panda_cardio_walking_start',
  cardio_guidance:'A brisk 30-minute walk on three non-lifting days. The Kite Beach loop is perfect. Keep the pace conversational.',
  targets:{training_days:4,steps_target:9000,sleep_target:7.5,cardio_minutes:30,cardio_days:3},access:'2027-04-25',
  measures:{waist:[84,78.2],hips:[102,98.4],chest:[94,91.6],upper_arm:[30.5,29.6],body_fat:[31.5,27.6],muscle_mass:[27.4,27.9]},
  supplement:'panda_supp_creatine',recipes:['recipe_04','recipe_07','recipe_13','recipe_37'],
  read:['welcome','guidelines','plans','nutrition','checkin','measure','progressive-overload','protein-guide','hub-fat-loss','upper-lower'],
  coach_notes:'Second 12-week block starts 25 Jan: keep four days, add a hip-thrust progression. Travels to London for work in February.',
  intake:{focus:['Glutes','Back','Shoulders'],days:4,minutes:60,years:1.5,neck:33,lifts:{squat:['working_set',40,8],bench_press:['working_set',25,8],deadlift:['unknown']},home:false,injury:'',aches:'Lower back stiffness after long flights'}},
 {key:'hamad',username:'demo-hamad',name:'Hamad Al Ketbi',sex:'Male',age:38,height:178,email:'hamad.alketbi@example.invalid',
  location:'Abu Dhabi, United Arab Emirates',country:'AE',tz:'Asia/Dubai',occupation:'Petroleum engineer (rotating shifts)',activity_level:'Lightly active',
  goal:'Rebuild strength and lose 8 kg after two years off',preferences:'Home-style Emirati dishes, rice with chicken or fish. Eats dinner late on shift days.',
  allergies:'None known',limitations:'Mild left-knee pain in deep squats; box squats to parallel.',
  package:'coaching',start:11,weeks:12,checkin:'Tuesday',weight:[96.0,91.2,88],arabic:true,
  program:{from:'studio_strength_four',name:'Hamad · Four-Day Strength',name_ar:'حمد · القوة في أربعة أيام',notes:'Four sessions a week around the rotation. On night-shift weeks, keep the first two sessions and the walks.',notes_ar:'أربع جلسات أسبوعياً حسب المناوبة. في أسابيع المناوبة الليلية، حافظ على أول جلستين والمشي.'},
  nutrition:{from:'studio_nutrition_everyday',name:'Hamad · Everyday Balanced',name_ar:'حمد · وجبات متوازنة يومية'},cardio:'panda_cardio_treadmill_steady',
  cardio_guidance:'25 minutes on the treadmill after two strength sessions, at a pace where you can still talk.',
  targets:{training_days:4,steps_target:8000,sleep_target:7,cardio_minutes:25,cardio_days:2},access:'2027-02-28',
  measures:{waist:[104,97.5],hips:[108,104.2],chest:[112,109.5],upper_arm:[37,37.4],body_fat:[29.8,25.9],muscle_mass:[36.1,36.8]},
  supplement:'panda_supp_strength',recipes:['recipe_39','recipe_19','recipe_14'],
  read:['welcome','guidelines','plans','strength-foundation','training-effort','hub-recovery'],
  coach_notes:'Rotation: two weeks days, one week nights. Knee responds well to box squats. Prefers voice notes but uses the portal chat.',
  intake:{focus:['Chest','Back','Quads'],days:4,minutes:60,years:6,neck:41,lifts:{squat:['1rm',120,null,true],bench_press:['1rm',100,null,true],deadlift:['working_set',140,5]},home:false,injury:'Left knee meniscus irritation in 2023, recovered',aches:''}},
 {key:'chloe',username:'demo-chloe',name:'Chloe Brennan',sex:'Female',age:29,height:170,email:'chloe.brennan@example.invalid',
  location:'Melbourne, Australia',country:'AU',tz:'Australia/Melbourne',occupation:'Primary school teacher',activity_level:'Very active',
  goal:'Run a half marathon in April and keep my strength',preferences:'Pescatarian. Big breakfasts, light dinners. Happy to repeat lunches.',
  allergies:'None known',limitations:'Tight calves after long runs. No jumping in the week of a long run over 16 km.',
  package:'coaching',start:11,weeks:16,checkin:'Wednesday',weight:[63.5,62.6,62],
  program:{from:'studio_three_day_build',name:'Chloe · Strength for Runners',notes:'Three full-body sessions around the running plan. Lift the day after the long run, never the day before.'},
  nutrition:{from:'studio_nutrition_pescatarian',name:'Chloe · Pescatarian Fuel'},cardio:'panda_cardio_bike_intervals',
  cardio_guidance:'Bike intervals on Tuesday replace one easy run. Keep the long run on Sunday at easy pace.',
  targets:{training_days:3,steps_target:12000,sleep_target:8,cardio_minutes:45,cardio_days:4},access:'2027-04-30',
  measures:{waist:[71,69.4],hips:[96,95.1],chest:[88,87.8],upper_arm:[27,27.2],body_fat:[24.2,22.6],muscle_mass:[26.1,26.5]},
  supplement:'panda_supp_training',recipes:['recipe_13','recipe_16','recipe_26','recipe_01'],
  read:['welcome','guidelines','plans','hub-cardio','hit-hiit','training-tempo','recovery','hub-recovery'],
  coach_notes:'Melbourne Half on 18 April. Taper strength volume from week 14. Watch calf load in hot weeks.',
  intake:{focus:['Glutes','Hamstrings','Core'],days:3,minutes:50,years:3,neck:31,lifts:{squat:['working_set',55,6],bench_press:['working_set',35,8],deadlift:['working_set',75,5]},home:false,injury:'Shin splints in 2022, recovered with physio',aches:'Tight calves after long runs'}},
 {key:'nikau',username:'demo-nikau',name:'Nikau Parata',sex:'Male',age:34,height:182,email:'nikau.parata@example.invalid',
  location:'Auckland, New Zealand',country:'NZ',tz:'Pacific/Auckland',occupation:'Electrician',activity_level:'Moderately active',
  goal:'Put on 4 kg of muscle training in my garage gym',preferences:'Big eater. Likes mince, rice, eggs and kumara. Packs lunch for site days.',
  allergies:'None known',limitations:'Right shoulder clicks on overhead pressing. Use a neutral grip.',
  package:'coaching',start:10,weeks:12,checkin:'Thursday',weight:[79.0,81.6,83],skipCurrent:true,
  program:{from:'studio_dumbbell_home',name:'Nikau · Garage Gym Builder',notes:'Three dumbbell sessions plus one optional pump session on Saturday. Use the slowest tempo you can own on the last set.'},
  nutrition:{shared:'nutrition_balanced'},cardio:'panda_cardio_rowing_steady',
  cardio_guidance:'Two easy 20-minute rows a week to keep the engine ticking over. Not on leg days.',
  targets:{training_days:3,steps_target:10000,sleep_target:8,cardio_minutes:20,cardio_days:2},access:'2027-02-14',
  measures:{waist:[83,83.4],hips:[98,99.0],chest:[102,104.6],upper_arm:[34,35.6],body_fat:[16.8,16.4],muscle_mass:[36.9,38.6]},
  supplement:'panda_supp_protein',recipes:['recipe_12','recipe_20','recipe_29','recipe_09'],
  read:['welcome','guidelines','plans','hub-muscle','progressive-overload','training-load-selection'],
  coach_notes:'Hard-gainer: keep calories up on site days. Dumbbells go to 32.5 kg; add a second bench angle in block 2.',
  intake:{focus:['Chest','Shoulders','Biceps'],days:3,minutes:60,years:2,neck:39,lifts:{squat:['unknown'],bench_press:['working_set',30,10],deadlift:['unknown']},home:true,injury:'',aches:'Right shoulder clicks overhead'}},
 {key:'omar',username:'demo-omar',name:'Omar Haddad',sex:'Male',age:42,height:175,email:'omar.haddad@example.invalid',
  location:'Sharjah, United Arab Emirates',country:'AE',tz:'Asia/Dubai',occupation:'Operations manager',activity_level:'Sedentary',
  goal:'Lose fat and have more energy for long workdays',preferences:'Avoids dairy. Eats out with clients twice a week. Prefers simple breakfasts.',
  allergies:'Lactose intolerant',limitations:'Desk job; hip flexors feel tight.',
  package:'nutrition_only',start:9,weeks:10,checkin:'Sunday',weight:[92.0,88.4,84],
  program:{shared:'plan_build'},nutrition:{from:'studio_nutrition_dairy_free',name:'Omar · Dairy-Free Rotation'},cardio:'',
  targets:{training_days:3,steps_target:8000,sleep_target:7,cardio_minutes:20,cardio_days:2},access:'2027-01-19',
  measures:{waist:[101,97.2],hips:[104,102.1],chest:[106,104.3],upper_arm:[34,33.8],body_fat:[27.5,25.1],muscle_mass:[34.2,34.4]},
  supplement:'panda_supp_omega',recipes:['recipe_10','recipe_36','recipe_22'],
  read:['welcome','nutrition','hub-eating-out','travel','swaps'],
  coach_notes:'Business dinners Tue and Thu: pre-plan the order. Responds well to step targets.',
  intake:{focus:['Back','Core'],days:3,minutes:45,years:0.5,neck:40,lifts:{squat:['unknown'],bench_press:['unknown'],deadlift:['unknown']},home:false,injury:'',aches:'Tight hips from sitting'}},
 {key:'mia',username:'demo-mia',name:'Mia Thompson',sex:'Female',age:27,height:168,email:'mia.thompson@example.invalid',
  location:'Brisbane, Australia',country:'AU',tz:'Australia/Brisbane',occupation:'Graphic designer',activity_level:'Moderately active',
  goal:'Plant-based eating that fuels three gym sessions a week',preferences:'Vegetarian, mostly plant-based. Loves tofu, lentils and curries.',
  allergies:'None known',limitations:'None',
  package:'nutrition_only',start:8,weeks:12,checkin:'Sunday',weight:[60.5,61.4,62],
  program:{shared:'plan_strength'},nutrition:{from:'studio_nutrition_vegetarian',name:'Mia · Plant-Forward Fuel'},cardio:'',
  targets:{training_days:3,steps_target:9000,sleep_target:8,cardio_minutes:20,cardio_days:2},access:'2027-03-14',
  measures:{waist:[68,68.3],hips:[94,95.2],chest:[86,86.6],upper_arm:[26,26.8],body_fat:[24.8,23.9],muscle_mass:[24.6,25.4]},
  supplement:'panda_supp_plant',recipes:['recipe_21','recipe_22','recipe_28','recipe_31'],
  read:['welcome','nutrition','protein-guide','hub-nutrition','hub-shopping'],
  coach_notes:'Protein was 70 g/day at intake; now ~105 g. Keep the soy and lentil staples.',
  intake:{focus:['Glutes','Shoulders'],days:3,minutes:60,years:1,neck:31,lifts:{squat:['working_set',35,10],bench_press:['unknown'],deadlift:['working_set',50,8]},home:false,injury:'',aches:''}},
 {key:'liam',username:'demo-liam',name:'Liam O\u2019Connor',sex:'Male',age:25,height:184,email:'liam.oconnor@example.invalid',
  location:'Perth, Australia',country:'AU',tz:'Australia/Perth',occupation:'Apprentice carpenter',activity_level:'Very active',
  goal:'Get stronger on the big lifts with three sessions a week',preferences:'Eats whatever is easy. Working on breakfast.',
  allergies:'None known',limitations:'None',
  package:'essential',start:7,weeks:10,checkin:'Monday',weight:[82.0,83.5,85],
  program:{from:'studio_three_day_build',name:'Liam · Three-Day Full Body'},nutrition:{shared:'nutrition_balanced'},cardio:'',
  targets:{training_days:3,steps_target:12000,sleep_target:8,cardio_minutes:0,cardio_days:0},access:'2027-02-21',
  measures:{waist:[82,82.5],hips:[97,97.8],chest:[100,101.9],upper_arm:[33,34.1]},
  read:['welcome','plans','strength-foundation','training-load-selection'],
  coach_notes:'Starter package. Interested in Elite once his apprenticeship pay rise comes through.',
  intake:{focus:['Chest','Back','Quads'],days:3,minutes:60,years:1,neck:38,lifts:{squat:['working_set',80,5],bench_press:['working_set',60,6],deadlift:['working_set',100,5]},home:false,injury:'',aches:''}},
 {key:'sophie',username:'demo-sophie',name:'Sophie Clarke',sex:'Female',age:36,height:163,email:'sophie.clarke@example.invalid',
  location:'Wellington, New Zealand',country:'NZ',tz:'Pacific/Auckland',occupation:'Nurse (shift work)',activity_level:'Moderately active',
  goal:'Two short strength sessions a week around night shifts',preferences:'Batch cooks on days off. Needs portable meals for night shifts.',
  allergies:'Shellfish',limitations:'Shift work: sessions move week to week.',
  package:'essential',start:5,weeks:6,checkin:'Friday',weight:[70.0,68.6,66],
  program:{from:'studio_busy_week',name:'Sophie · Busy-Week Essentials'},nutrition:{shared:'nutrition_balanced'},cardio:'',
  targets:{training_days:2,steps_target:8000,sleep_target:7,cardio_minutes:0,cardio_days:0},access:'2027-03-07',
  measures:{waist:[80,78.6],hips:[101,100.1],chest:[92,91.4],upper_arm:[30,29.7]},
  read:['welcome','plans','hub-real-life','consistency-guide'],
  coach_notes:'Roster changes every fortnight. Two 35-minute sessions is the target; anything extra is a bonus.',
  intake:{focus:['Back','Glutes','Core'],days:2,minutes:35,years:0,neck:32,lifts:{squat:['unknown'],bench_press:['unknown'],deadlift:['unknown']},home:false,injury:'',aches:''}}
];

// --- Check-in text ---------------------------------------------------------------------------------------
// Older weeks draw from these pools; the latest weeks are written out. Hamad's are in Arabic (DRAFT).
const POOLS={
 layla:{
  training:['All four sessions done. Upper A felt strong.','Lower B was hard but the hip hinge felt better than last week.','Moved Thursday to Friday because of a late meeting, still got all four in.','Goblet squat up to 16 kg for 10. Rows feel more natural now.','Three of four sessions. Skipped Lower B, legs were wrecked from Lower A.'],
  nutrition:['Meal prep on Saturday made the week easy.','Two work lunches out, chose grilled fish both times.','Hungry in the afternoons. The yogurt snack helped.','Stuck to the plan Sunday to Thursday, weekend was looser.','Breakfast is easy now, dinners are the hard part.'],
  wins:['Jeans from last year fit again.','Walked 10k steps four days in a row.','Did my first proper push-up from the floor.','Slept better after cutting the late coffee.','No snacking at my desk this week.'],
  challenges:['Late meetings on Tuesday and Wednesday.','Low energy on Monday after a long weekend.','A birthday dinner on Friday.','Back felt tight after the flight from Riyadh.','Hard to hit protein on busy days.'],
  questions:['Can I swap the cable row for a dumbbell row?','Is it OK to walk on lifting days too?','Should I go up in weight on the goblet squat?','What should I eat before an early session?',''],
  feedback:['Great week, Layla. Keep the same loads next week and add one rep where you can.','Lovely consistency. Your waist is down another centimetre. Keep the walks going.','Good call moving the session rather than skipping it. That is exactly how this works.','Yes, add 2 kg on the goblet squat next week. Your last sets looked solid in the notes.','Protein tip: add the Greek yogurt bowl as a mid-afternoon snack on office days.']},
 chloe:{
  training:['All three lifts done plus 34 km running.','Long run 16 km at easy pace, legs held up well.','Strength felt good, deadlift moved fast at 75 kg.','Only two lifts this week, school camp on Thursday and Friday.','Bike intervals were brutal but I finished all six.'],
  nutrition:['Pre-run toast and banana works well.','Got the fish tacos in twice, so good.','Forgot snacks at school two days and was starving by 3 pm.','Hit the plan most days, a bit low on carbs before the long run.','Hydration much better with the bottle on my desk.'],
  wins:['New 10 km PB: 52:40.','Calves didn\u2019t complain after the long run.','First time deadlifting my body weight.','Ran with the club on Saturday and kept up easily.','Kept three lifts in a busy week.'],
  challenges:['Hot weather made the long run hard.','School reports week, very little sleep.','Calves tight after the hill session.','Hard to fit lifting in around parent-teacher night.','Busy weekend with family.'],
  questions:['Should I lift the day after a long run or rest?','Can I swap the bike for an easy run?','What should I eat on the morning of a long run?','Do I need gels for a half marathon?',''],
  feedback:['Brilliant work. Keep the long run easy and let the strength sessions do their job.','Smart to cut the third lift in a camp week. Two good sessions beat three rushed ones.','Fuelling: add a second carb source the night before the long run, like rice with dinner.','Nice PB! We hold the strength volume for two more weeks, then start the taper plan.','Calves: add the calf raises from the cool-down on Monday and Friday as well.']},
 nikau:{
  training:['All three sessions, added the Saturday pump session too.','Dumbbell press went up to 30 kg for 8.','Missed Wednesday, long day on site. Made it up on Saturday.','Split squats are humbling. Did all sets though.','Felt strong, rows at 32.5 kg for 10.'],
  nutrition:['Ate everything on the plan, still hungry on site days.','Breakfast is getting easier, two eggs and oats every day.','Takeaways on Friday, but I hit protein.','Smoothie before bed is helping me get the calories in.','Packed lunch every site day this week.'],
  wins:['Up another half a kilo.','Shoulder felt fine with the neutral grip.','Arms look bigger in my work shirts.','Ten sets of chin-ups done this week.','Slept eight hours most nights.'],
  challenges:['Long site days, tired in the evenings.','Hard to eat enough on 12-hour days.','Hot garage in the afternoon.','Kids were sick, so sleep was rough.','Wrist sore after a day of overhead work.'],
  questions:['Should I buy heavier dumbbells?','Can I train two days in a row?','Is creatine worth it?','How much should I eat on rest days?',''],
  feedback:['Good stuff. Weight is moving up at the right pace. Keep the evening smoothie.','Heavier dumbbells will help in block 2. For now, slow the lowering to three seconds.','Yes, two days in a row is fine. Just keep upper and lower apart.','Rest-day eating stays the same. You are building on those days too.','Great consistency on site days. That is where most people fall off.']},
 hamad:{
  training:['أكملت الجلسات الأربع. القرفصاء على الصندوق مريحة للركبة.','ثلاث جلسات فقط بسبب المناوبة الليلية.','رفعت ٥ كغ إضافية في تمرين الضغط على البنش.','الجلسة الأولى كانت صعبة بعد المناوبة لكن أكملتها.','مشيت على جهاز المشي بعد كل جلسة.'],
  nutrition:['التزمت بالخطة في أيام العمل.','عشاء عائلي يوم الجمعة، لكنني اخترت الأطباق المشوية.','تحسن تناول البروتين مع الإفطار الجديد.','صعوبة في الالتزام أثناء المناوبة الليلية.','شربت الماء بانتظام هذا الأسبوع.'],
  wins:['خسرت كيلوغراماً هذا الأسبوع.','لم أشعر بألم في الركبة.','نمت سبع ساعات معظم الليالي.','مشيت ١٠ آلاف خطوة يومياً تقريباً.','أصبحت الملابس أوسع.'],
  challenges:['المناوبة الليلية أثرت على النوم.','اجتماعات طويلة في العمل.','الجو العائلي في نهاية الأسبوع.','تعب بعد السفر إلى العين.','الجوع في المساء.'],
  questions:['هل أستطيع التمرين بعد المناوبة الليلية مباشرة؟','متى أزيد الوزن في القرفصاء؟','هل يمكن استبدال جهاز المشي بالمشي في الخارج؟','ماذا آكل قبل التمرين صباحاً؟',''],
  feedback:['عمل رائع يا حمد. استمر على نفس الأوزان وأضف تكراراً واحداً إن أمكن.','قرار ذكي بتخفيف الجلسات في أسبوع المناوبة.','يمكنك زيادة ٢٫٥ كغ في القرفصاء الأسبوع القادم.','المشي في الخارج ممتاز في هذا الطقس، نفس المدة والوتيرة.','حافظ على الإفطار الجديد، فهو يساعدك على الشبع.']}
};
// The latest weeks, written out. Index 0 is this week (DEMO_TODAY's week), 1 last week, and so on.
const LATEST={
 layla:{
  0:{training:'All four sessions done. Hip thrust up to 50 kg for 10 and the upper days felt strong.',nutrition:'Back on the meal prep after the holidays. Two client lunches, both grilled fish and salad.',wins:'Down to 68.9 kg, nearly at my goal. My squat is up 10 kg since November.',challenges:'Late finishes on Monday and Tuesday made the evening sessions tough.',questions:'Can we keep four days a week in the next block? It fits around work really well.',status:'reviewed',feedback:'Fantastic block, Layla. 5.1 kg down, your waist is down 6 cm and every main lift has gone up. Yes, we keep four days. I will build the next 12 weeks around the hip thrust and your London trip in February.',private:'Ready for block 2. Consider a deload in the London week.'},
  1:{training:'Three of four sessions. Lower B missed, flight back from Muscat.',nutrition:'Better than expected. Kept breakfast and lunch on plan.',wins:'Walked every morning, even on holiday.',challenges:'Getting back into routine after the New Year break.',questions:'',feedback:'Good recovery week. Three sessions straight after a holiday is a win. Back to all four this week.'},
  2:{training:'Two sessions, New Year in Muscat with family.',nutrition:'Lots of family dinners. Tried to keep the portions sensible.',wins:'Long walks on the beach every day.',challenges:'Holiday week, no meal prep.',questions:'Should I do anything extra to make up for the week?',adherence:68,feedback:'Nothing extra needed. One week does not undo eight. Pick the plan back up on Saturday and send your check-in as usual.'}},
 chloe:{
  0:{training:'All three lifts. 18 km long run on Sunday at 5:55 pace, bike intervals on Tuesday.',nutrition:'Good week. Struggled to eat enough on Sunday after the long run in the heat.',wins:'Longest run ever: 18 km. Deadlift 80 kg for 5.',challenges:'It was 34 degrees on Sunday, so the long run was a slog. Calves tight on Monday.',questions:'With 14 weeks to race day, when do we start cutting back the lifting?',status:'submitted'},
  1:{training:'Three lifts and 30 km of running. School holidays helped.',nutrition:'Prepped lunches for the whole week.',wins:'Ran the club 10 km in 52:40, a new PB.',challenges:'Busy Christmas week with family visiting.',questions:'',feedback:'A 10 km PB in Christmas week is brilliant. The strength work is paying off. Same plan this week.'}},
 nikau:{
  1:{training:'All three sessions plus the Saturday pump. Incline press 30 kg for 9.',nutrition:'Hit the calories most days. The evening smoothie is the key.',wins:'81.6 kg this morning, up 2.6 kg since we started.',challenges:'Back on site after the break, long days.',questions:'Should I buy the 35 kg dumbbells for block 2?',feedback:'Weight is climbing at exactly the right pace, and your pressing is up 20%. Yes, get the 35s. We will use them for rows and split squats in block 2.'}},
 hamad:{
  0:{training:'أكملت الجلسات الأربع رغم أسبوع المناوبة. القرفصاء ١٠٠ كغ لخمس تكرارات دون ألم في الركبة.',nutrition:'التزمت بالخطة في أيام العمل، وعشاء عائلي واحد يوم الجمعة.',wins:'وزني ٩١٫٢ كغ، أقل بـ ٤٫٨ كغ منذ البداية.',challenges:'النوم بعد المناوبة الليلية ما زال صعباً.',questions:'هل يمكن أن نبدأ برنامجاً جديداً بعد هذا الأسبوع؟',status:'submitted'},
  1:{training:'ثلاث جلسات، والرابعة مشي طويل.',nutrition:'جيد جداً، حتى في عطلة رأس السنة.',wins:'رفعت ٨٠ كغ في الضغط على البنش.',challenges:'عطلة رأس السنة.',questions:'',feedback:'أسبوع ممتاز يا حمد. ٨٠ كغ في البنش إنجاز كبير. استمر.'}}
};

// --- Chat threads: [days before DEMO_TODAY, local time, 'coach'|'client', text] ---------------------------
const CHAT={
 layla:[[73,'09:12','coach','Welcome aboard, Layla! Your Upper / Lower plan and your Mediterranean meal plan are live in the portal. Start with Monday\u2019s Upper A and finish each set with about two reps in reserve.'],
  [73,'12:40','client','Thank you! Just went through everything. Quick one: my building gym has no cable machine. What should I use instead of the cable row?'],
  [73,'13:05','coach','Use the one-arm dumbbell row: same sets and reps. I\u2019ve added a note to your plan.'],
  [56,'19:22','client','Hit 10 reps on the goblet squat with the 16 kg today!'],
  [55,'08:30','coach','Great work. Next Lower A, go up to 18 kg and aim for 8 good reps.'],
  [36,'17:45','client','Work trip to Riyadh next week. The hotel gym only has dumbbells up to 20 kg.'],
  [36,'18:10','coach','No problem. Keep the same days and swap the barbell lifts for the dumbbell versions. Walk every morning and log it in Activity.'],
  [16,'20:15','client','Not the cleanest week: New Year in Muscat with the family. Back on track on Saturday.'],
  [16,'20:32','coach','Enjoy it! One week doesn\u2019t undo eight. Send your check-in as usual and we\u2019ll pick it straight back up.'],
  [1,'18:05','client','Check-in sent! 68.9 kg this morning. I can\u2019t believe I\u2019m nearly at my goal.'],
  [0,'08:52','coach','Reviewed it this morning: 5.1 kg down and your squat is up 10 kg. Let\u2019s plan the next 12-week block on Sunday.'],
  [0,'09:01','client','Yes please! Can we keep four days a week? It fits so well around work.']],
 chloe:[[80,'07:15','coach','Hi Chloe, welcome! Your strength plan is built around the running: lift the day after the long run, never the day before.'],
  [80,'16:40','client','Perfect, thanks. Is it OK to do the bike intervals on a run day?'],
  [80,'17:02','coach','Use them instead of Tuesday\u2019s easy run, not on top of it.'],
  [44,'11:20','client','14 km long run done at 5:50 pace. Calves were tight afterwards.'],
  [44,'12:05','coach','Nice pace. Add the calf raises from the cool-down to Monday and Friday this week.'],
  [11,'09:30','client','10 km PB at parkrun this morning: 52:40!'],
  [11,'10:02','coach','Huge! That\u2019s the strength work paying off.'],
  [1,'19:40','client','Sent my check-in. It was 34 degrees on Sunday, so the long run was a bit of a slog.']],
 hamad:[[80,'08:00','coach','مرحباً حمد، أهلاً بك! خطتك جاهزة في البوابة. ابدأ بجلسة الاثنين وخفف عمق القرفصاء إذا شعرت بالركبة.'],
  [80,'21:15','client','شكراً كوتش. أعمل بنظام المناوبات، هل أستطيع تغيير أيام التمرين؟'],
  [79,'08:10','coach','بالتأكيد. المهم أربع جلسات في الأسبوع، والترتيب حسب جدولك.'],
  [38,'22:05','client','أسبوع المناوبة الليلية صعب، تمرنت مرتين فقط.'],
  [37,'07:55','coach','لا بأس. في أسابيع المناوبة الليلية، جلستان والمشي يكفيان.'],
  [2,'20:30','client','أرسلت المتابعة الأسبوعية. القرفصاء ١٠٠ كغ بدون ألم في الركبة!']],
 nikau:[[73,'07:30','coach','Kia ora Nikau! Your garage gym plan is live. Three dumbbell sessions plus an optional Saturday pump.'],
  [73,'18:20','client','Sweet as. Got the adjustable dumbbells and a bench set up already.'],
  [45,'19:05','client','Shoulder clicked again on the overhead press.'],
  [45,'19:30','coach','Switch to the neutral-grip press for now. Same sets and reps. Let me know how it feels.'],
  [42,'18:45','client','Much better with the neutral grip. No click.'],
  [7,'20:10','client','81.6 kg this morning! Should I buy the 35 kg dumbbells?'],
  [6,'08:15','coach','Yes, get them. We\u2019ll use them for rows and split squats in block 2.']],
 omar:[[66,'08:30','coach','Welcome, Omar! Your dairy-free meal plan is ready, and the four-day training plan is in Workouts.'],
  [66,'13:10','client','Thanks. I have client dinners twice a week. What should I order?'],
  [66,'13:40','coach','Grilled meat or fish, salad, and rice or bread, not both. The Eating Out guide in Education has a full list.'],
  [9,'21:00','client','Down 3.6 kg so far and my energy in the afternoons is much better.']],
 mia:[[59,'10:05','coach','Hi Mia! Your plant-forward plan gets you to about 105 g of protein a day. Tofu, lentils and soy milk do the heavy lifting.'],
  [58,'12:30','client','Love it. The chickpea curry is already a favourite.'],
  [4,'18:15','client','Squat up to 45 kg for 8!'],
  [4,'18:40','coach','Brilliant. Keep it there one more week, then add 2.5 kg.']],
 liam:[[52,'06:30','coach','G\u2019day Liam! Three full-body sessions a week. Start light and learn the setups.'],
  [52,'17:50','client','Cheers. Is it OK to train after work, about 5 pm?'],
  [52,'18:05','coach','Perfect time. Have a snack around 3 pm so you have the energy.']],
 sophie:[[38,'14:00','coach','Hi Sophie! Two 35-minute sessions a week, on whatever days your roster allows.'],
  [37,'08:40','client','Thanks! I\u2019m on nights this week, so probably Tuesday and Friday afternoons.'],
  [3,'15:20','client','Two sessions done again this week. Feeling stronger on the rows.'],
  [3,'17:05','coach','Love it. Two sessions every week, whatever the roster: that\u2019s the win.']]
};

const ACTIVITY_NOTES=['','','','','','Rest day, long walk with the family.','','Rained, so I walked indoors.','','',''];

// --- Builders ---------------------------------------------------------------------------------------------
const round=(v,d=1)=>Math.round(v*10**d)/10**d;
const ease=p=>1-(1-p)**1.6;

// Everything the seed writes, from DEMO_TODAY, the coach's account id, each client's account id and the
// shared content already on dev (plans, recipes, supplement templates, exercise ids).
export function build({today,coachId,uids,shared}){
 const thisMonday=monday(today),W=n=>addDays(thisMonday,-7*n);
 const out={plans:[],clients:[],records:[],threads:[],messages:[],events:[],invoices:[]};
 const tag={demo_seed:DEMO_TAG};
 for(const p of PEOPLE){
  const rnd=random(DEMO_TAG+p.key),uid=uids[p.key],start=W(p.start),end=addDays(start,p.weeks*7-1);
  // Plans: a published personal copy of a built-in plan, or a shared published plan.
  const copy=(spec,type)=>{
   if(spec.shared)return spec.shared;
   const base=shared[type].get(spec.from);if(!base)throw Error(`Built-in plan ${spec.from} is missing on dev.`);
   const id=`demo_${type==='programs'?'program':'nutrition'}_${p.key}`;
   const data={...structuredClone(base),...tag,id,name:spec.name,status:'published',version:1,versions:[]};
   if(spec.name_ar)data.name_ar=spec.name_ar;else delete data.name_ar;
   if(type==='programs'){data.weeks=p.weeks;if(spec.notes)data.notes=spec.notes;if(spec.notes_ar)data.notes_ar=spec.notes_ar;else if(spec.notes)delete data.notes_ar;}
   out.plans.push({kind:type,id,owner_id:null,data});return id;
  };
  const program_id=copy(p.program,'programs'),nutrition_id=copy(p.nutrition,'nutrition_plans');
  // Cardio: a personal copy of the built-in cardio template, without the template's note to the coach
  // ("Coach template: review suitability ... before assignment."), which clients would otherwise see.
  let cardio_id='';
  if(p.cardio){
   const base=shared.programs.get(p.cardio);if(!base||base.plan_type!=='cardio')throw Error(`Cardio template ${p.cardio} is missing on dev.`);
   cardio_id=`demo_cardio_${p.key}`;
   const data={...structuredClone(base),...tag,id:cardio_id,status:'published',version:1,versions:[]};
   const first=p.name.split(' ')[0],plain=n=>String(n||'').replace(/^[0-9\u0660-\u0669]+\s*·\s*/,'');
   data.name=`${first} · ${plain(base.name)}`;
   const firstAr=(p.program.name_ar||p.nutrition.name_ar||'').split(' · ')[0];
   if(firstAr)data.name_ar=`${firstAr} · ${plain(base.name_ar)}`;else delete data.name_ar;
   data.notes=String(data.notes||'').replace(/^Coach template:[^.]*\.\s*/,'');
   data.notes_ar=String(data.notes_ar||'').replace(/^نموذج للمدرب:[^.]*\.\s*/,'');
   out.plans.push({kind:'programs',id:cardio_id,owner_id:null,data});
  }
  const progExercises=(shared.programs.get(p.program.from||p.program.shared)?.sessions||[]).flatMap(s=>s.exercises.map(x=>x.exercise_id));
  const favorites=[...new Set(progExercises)].filter(id=>shared.catalogueIds.has(id)).slice(0,4);
  const template=p.supplement?shared.templates.get(p.supplement):null;
  if(p.supplement&&!template)throw Error(`Supplement template ${p.supplement} is missing on dev.`);
  const client={id:uid,...tag,name:p.name,email:p.email,location:p.location,country:p.country,timezone:p.tz,age:p.age,sex:p.sex,height:p.height,
   weight:p.weight[1],goal_weight:p.weight[2],goal:p.goal,occupation:p.occupation,activity_level:p.activity_level,preferences:p.preferences,
   allergies:p.allergies,limitations:p.limitations,package_id:p.package,program_id,nutrition_id,cardio_id,status:'active',
   start_date:start,end_date:end,access_expires_on:p.access,checkin_day:p.checkin,...p.targets,cardio_guidance:p.cardio_guidance||'',
   favorites,read_articles:p.read.filter(id=>shared.articleIds.has(id)),onboarding:{profile:true,guidelines:true,plans:true},
   ...(template?{supplement_template_id:template.id,supplement_template_version:template.version||1,supplement_plan_name:template.name,supplement_plan_name_ar:template.name_ar||'',supplement_plan_notes:template.notes||'',supplement_plan_notes_ar:template.notes_ar||''}:{})};
  out.clients.push({kind:'clients',id:uid,owner_id:uid,data:client});
  out.records.push({kind:'client_private',id:uid,owner_id:uid,data:{id:uid,coach_notes:p.coach_notes}});
  out.records.push({kind:'supplements',id:uid,owner_id:uid,data:{id:uid,items:template?structuredClone(template.items).map(x=>({...x,start_date:start})):[]}});

  // Weekly measurements and check-ins. w counts weeks back from this week.
  const elite=p.package==='coaching',ciOffset=offsetOf(p.checkin);
  const measureDay=w=>{const d=addDays(W(w),elite?ciOffset:0);return d>today?today:d;};
  const lastW=p.skipCurrent?1:0;
  const trend=(a,b,w,noise=0.12,bump=0)=>{if(w===lastW)return b;if(w===p.start)return a;const prog=ease((p.start-w)/(p.start-lastW));const jitter=w<=lastW+1?0:(rnd()-.5)*2*noise;return round(a+(b-a)*prog+jitter+(w===2?bump:0));};
  const losing=p.weight[1]<p.weight[0];
  const weights={};
  for(let w=p.start;w>=lastW;w--){
   const date=measureDay(w),weight=trend(p.weight[0],p.weight[1],w,.15,losing?.35:0);weights[w]=weight;
   const values={weight};for(const [k,[a,b]] of Object.entries(p.measures))values[k]=trend(a,b,w,k==='body_fat'||k==='muscle_mass'?.15:.2);
   out.records.push({kind:'measurements',id:`demo_measure_${p.key}_${date}`,owner_id:uid,data:{id:`demo_measure_${p.key}_${date}`,client_id:uid,date,values,notes:w===p.start?'Starting measurements':''}});
  }
  if(elite){
   const pool=POOLS[p.key],latest=LATEST[p.key]||{};
   for(let w=p.start;w>=0;w--){
    if(w===0&&p.skipCurrent)continue;
    const week=W(w),date=addDays(week,ciOffset),L=latest[w]||{},i=(p.start-w)%5,pick=k=>L[k]??pool[k][(i+(k.length%3))%pool[k].length];
    const status=L.status||'reviewed',holiday=w===2;
    const ci={id:`demo_checkin_${p.key}_${week}`,client_id:uid,week,date,status,weight:weights[w],
     energy:holiday?3:3+Math.round(rnd()*2),sleep_hours:round(6.4+rnd()*1.5),sleep_quality:holiday?3:3+Math.round(rnd()*2),hunger:2+Math.round(rnd()*2),
     digestion:3+Math.round(rnd()*2),stress:holiday?2:2+Math.round(rnd()*2),adherence:L.adherence??Math.round(holiday?70:78+rnd()*17),
     training_days:Math.max(0,Math.min(7,holiday?2:p.targets.training_days-(rnd()<.25?1:0))),
     training:pick('training'),nutrition:pick('nutrition'),wins:pick('wins'),challenges:pick('challenges'),questions:pick('questions'),
     coach_feedback:status==='reviewed'?(L.feedback??pool.feedback[i%pool.feedback.length]):'',
     reviewed_at:status==='reviewed'?(w===0?today:addDays(date,1)):null};
    out.records.push({kind:'checkins',id:ci.id,owner_id:uid,data:ci});
    out.records.push({kind:'checkin_private',id:ci.id,owner_id:uid,data:{id:ci.id,client_id:uid,coach_private:L.private||(status==='reviewed'?'Reviewed. No changes needed.':'')}});
    out.events.push({actor_id:uid,owner_id:uid,label:'Submitted weekly check-in',at:at(date,'19:30',p.tz)});
    if(status==='reviewed')out.events.push({actor_id:coachId,owner_id:uid,label:'Saved checkins',at:at(ci.reviewed_at,w===0?'08:45':'09:30',COACH_TZ)});
   }
  }

  // Daily activity for the last four weeks; today is only partly logged.
  for(let d=27;d>=0;d--){
   const date=addDays(today,-d),dow=weekday(date),isToday=d===0;
   if(p.package==='essential'&&rnd()<.25&&!isToday)continue;
   const trainingDay=((shared.programs.get(p.program.from||p.program.shared)?.sessions)||[]).some(s=>s.day===dow);
   const cardioDay=p.targets.cardio_days>0&&!trainingDay&&rnd()<p.targets.cardio_days/4;
   const id=`demo_activity_${p.key}_${date}`;
   out.records.push({kind:'activity',id,owner_id:uid,data:{id,client_id:uid,date,
    steps:isToday?null:Math.round(p.targets.steps_target*(0.78+rnd()*0.42)/10)*10,
    cardio:isToday?null:cardioDay?p.targets.cardio_minutes+Math.round(rnd()*10):0,
    water:isToday?1.25:round(1.8+rnd()*1.2),sleep:round(6.2+rnd()*1.8),
    habits:isToday?{meals:true,movement:false,routine:true}:{meals:rnd()<.85,movement:rnd()<.8,routine:rnd()<.75},
    notes:isToday?'':ACTIVITY_NOTES[Math.floor(rnd()*ACTIVITY_NOTES.length)]}});
  }

  // Recipes the coach assigned (nutrition packages only).
  for(const [n,rid] of (p.recipes||[]).entries()){
   const r=shared.recipes.get(rid);if(!r||r.status!=='published')throw Error(`Recipe ${rid} is missing or not published on dev.`);
   const id=`demo_recipe_${p.key}_${rid}`;
   out.records.push({kind:'recipe_assignments',id,owner_id:uid,data:{id,client_id:uid,recipe_id:rid,recipe_version:r.version,recipe:structuredClone(r),servings:1,time:['07:30','12:30','19:00','16:00'][n%4],note:n===0?'A favourite for busy mornings.':'',assigned_at:addDays(start,7+n*7)}});
   out.events.push({actor_id:coachId,owner_id:uid,label:'Assigned recipe to 1 client(s)',at:at(addDays(start,7+n*7),'10:15',COACH_TZ)});
  }

  // The intake questionnaire, submitted (the database stamps the submission time).
  const I=p.intake,cond=Object.fromEntries(['arthritis','back_pain','knee_pain','shin_splints','muscle_pain','foot_pain','light_headedness','chest_pain','epilepsy','diabetes','high_cholesterol','smoking','high_triglycerides','respiratory_disease','high_blood_pressure','coronary_disease','heart_disease','stroke','pregnancy','family_coronary_before_55'].map(k=>[k,false]));
  if(p.key==='hamad')cond.knee_pain=true;if(p.key==='layla')cond.back_pain=true;
  const lift=([type,value=null,reps=null,estimated=false])=>({type,value:type==='unknown'?null:value,unit:'kg',reps:type==='working_set'?reps:null,estimated:type==='1rm'?!!estimated:false});
  const equipment=['barbells','dumbbells','squat_racks','benches','cable_machines','smith_machine','leg_press','glute_ham_raise','back_raise_45','cardio_equipment'];
  const homeHas=['dumbbells','benches'];
  out.records.push({kind:'client_intake',id:uid,owner_id:uid,data:{id:uid,form_version:1,status:'submitted',
   personal:{neck_cm:I.neck,waist_cm:p.measures.waist[0]},
   medical:{conditions:cond,conditions_confirmed:true,injuries_past_5_years:{present:!!I.injury,details:I.injury},ongoing_aches:{present:!!I.aches,details:I.aches},exercise_contraindications:{present:false,details:''},medications:{present:false,details:''}},
   training:{experience_years:I.years,lifts:{squat:lift(I.lifts.squat),bench_press:lift(I.lifts.bench_press),deadlift:lift(I.lifts.deadlift)}},
   goals:{focus_muscles:I.focus},schedule:{days_per_week:I.days,minutes_per_session:I.minutes},
   equipment:{items:Object.fromEntries(equipment.map(k=>[k,{available:I.home?homeHas.includes(k):true,details:I.home&&k==='dumbbells'?'Adjustable, up to 32.5 kg':''}])),notes:I.home?'Garage gym with a pull-up bar and a rower.':''},
   other:{notes:''},consent:{health_data:true,language:p.arabic?'ar':'en'}}});

  // A private chat with the coach. The client has read everything; the coach has not read the client's last message.
  const thread=crypto.randomUUID(),msgs=CHAT[p.key]||[];
  out.threads.push({id:thread,coach_id:coachId,client_id:uid,created_at:at(start,'08:00',COACH_TZ)});
  msgs.forEach(([daysAgo,time,who,body],n)=>{const tz=who==='coach'?COACH_TZ:p.tz;out.messages.push({thread,key:p.key,n,sender_id:who==='coach'?coachId:uid,who,body,created_at:at(addDays(today,-daysAgo),time,tz)});});
  out.events.push({actor_id:coachId,owner_id:uid,label:'Saved clients',at:at(addDays(start,-2),'16:20',COACH_TZ)});
 }
 // Invoice documents (manual; no payments). UAE VAT 5%.
 const inv=(n,key,date,name,price,notes='Payment is arranged separately.')=>{const p=PEOPLE.find(x=>x.key===key),uid=uids[key],id='demo_invoice_'+n;
  out.records.push({kind:'invoices',id,owner_id:uid,data:{id,number:'TWP-'+date.slice(0,4)+'-'+String(n).padStart(3,'0'),client_id:uid,date,currency:'AED',lines:[{name,quantity:1,price}],discount:0,tax:5,notes}});};
 inv(11,'hamad',W(11),'Elite coaching · 12 weeks',2400);inv(12,'chloe',W(11),'Elite coaching · 16 weeks',3000);
 inv(14,'layla',W(10),'Elite coaching · 12 weeks',2400);inv(15,'nikau',W(10),'Elite coaching · 12 weeks',2400);
 inv(18,'omar',W(9),'Pro coaching · 12 weeks',1500);inv(2,'layla',addDays(today,-1),'Elite coaching · 12-week renewal',2400,'Renewal from 25 January. Payment is arranged separately.');
 return out;
}
