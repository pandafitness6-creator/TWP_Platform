# Full flows {#flows}
Eight stories from start to end. Each one says who does what, what each person sees, and which emails and alerts go out.

## A client buys on the website {#flow-buy}

| Who | Does what | Sees | Emails and alerts |
|---|---|---|---|
| Client | Chooses a package and pays | A thank-you page with the order number | "Your receipt for order ..." |
| Website and portal | Make the account within a minute or two | - | To the client: "Set up your Train With Panda Coaching Portal account" |
| You | Nothing yet | The new client on your Overview, with "Needs a plan" | Email to you: "New sale" |
| Client | Chooses a password | The portal, with the intake questions | - |

### The client chooses and pays

1. The client opens a package and presses **Buy now**.
2. Fills in name, email and phone number.
3. Ticks the box for the terms and the refund policy.
:: a-package | Step 1 ; a-details | Step 2 ; a-agree | Step 3

4. Presses **Place order**.
5. Pays by card on the Stripe page. You never see the card number.
:: a-place | Step 4 ; a-stripe | Step 5 ; a-thanks | The thank-you page

! The email address on the order decides who gets the account. If a client pays for someone else, that person's email address must be on the order.

### The client gets the emails

6. The client opens the second email and presses the button in it. The link works for 48 hours and only once.
:: a-mail-receipt | The receipt ; a-mail-setup | Step 6: the setup email

7. After choosing the language, the client chooses a password of at least 12 characters.
8. Presses **Save password & open portal**. The portal opens and the days start to count from today.
:: a-password | Steps 7 and 8 ; a-inside | The portal opens

i A client who does not use the link gets reminders. See [the 14-day start rule](#flow-emails).

### What you see

You get the email "New sale" with the amount, the package and the order number. The client answers the intake next. Your phone tells you when the answers are in: see [the first week](#flow-first-week).

1. The new client is on your **Overview** and under **Clients**: "Needs a plan", and since when. Press **Open** to see the client's page.
:: a-mail-sale | Your email ; a-coach-new | Overview: a new client ; a-coach-client | The same client under Clients

## The coach adds a client by hand {#flow-add}

Use this for a client who pays you in another way, or for a free place.

| Who | Does what | Sees | Emails and alerts |
|---|---|---|---|
| You | Add the client and send the access details | A username and a start password, shown once | None. The portal sends no email |
| Client | Signs in and chooses a new password | The portal, with the intake questions | None |

1. In the portal open **Clients** and press **Add client**.
2. Type the name.
3. Type a username, for example the first name and a letter.
4. Choose the package.
:: b-clients | Step 1 ; b-form1 | Steps 2 to 4

5. Check the end date. It is filled in from the package. The buttons set another date.
6. Type the client's email. It is needed for a forgotten password and for the Renew email.
7. Press **Add client**.
:: b-form2 | Steps 5 and 6 ; b-form3 | Step 7

8. Press **Copy access details** and send them to the client, for example by WhatsApp. The start password is shown only once.
:: b-details | Step 8

! The start password is private. Send it only to the client. If it is lost, make a new one: see [login help](#client-login).

### What the client does

9. The client opens the portal and types the username and the start password.
10. Presses **Sign in**.
11. Types the start password again, and a new password twice.
12. Presses **Save password & continue**. The start password stops working.
:: b-signin | Steps 9 and 10 ; b-own-password | Steps 11 and 12 ; b-inside | The portal opens

i If this client later buys on the website with the same email address, the website knows them. The days are added to this account.

## The first week {#flow-first-week}

| Who | Does what | Sees | Emails and alerts |
|---|---|---|---|
| Client | Answers the intake | Six short steps | To you: "A new intake has been submitted." |
| You | Read the answers, give a plan, say hello | The client under "Needs you" | To the client: "Your coach updated your plan." and "You have a new message." |
| Client | Follows the plan | Today, with the first-week card | None |

### The client answers the intake

1. The client answers six steps and presses **Save and continue** after each one.
:: c-intake1 | 1. About you ; c-intake2 | 2. Health screening ; c-intake3 | 3. Training background

:: c-intake4 | 4. Your goals ; c-intake5 | 5. Your schedule ; c-intake6 | 6. Your gym

2. In the last step the client agrees to the use of the answers.
3. Presses **Submit intake**.
:: c-submit | Steps 2 and 3 ; c-submitted | The answers are sent

Nobody gets a plan by itself. Until you give one, Today says that you are preparing it, and nothing counts as missed.
:: c-wait | What the client sees while waiting

### You read the answers

4. On **Overview**, press **Open** next to the client.
5. Open **Health and intake** and read the answers. Look first at the health answers with a mark.
:: c-overview | Step 4 ; c-health | Step 5 ; c-answers | The answers

! A marked health answer means: talk to the client before the first workout. The portal gives no medical advice.

### You give the plan

6. Under **Plans**, next to Training, press **Choose a plan**.
7. Press **Assign** next to the right plan.
:: c-plans | Step 6 ; c-choose | Step 7

8. Did the client answer yes to a health question? Read the answers again and tick **I have read these answers.**
9. Press **Assign and make active**. The client can start.
:: c-read | Steps 8 and 9 ; c-active | The client is active

i Without a health answer steps 8 and 9 do not appear: two taps and the client is active. If age, height or weight is missing, you type it in the same window.

10. Do the same for **Cardio**. For Pro and Elite, also for **Nutrition** and **Supplements**.
:: c-cardio | Step 10

11. Press **Edit targets**.
12. Fill in training days, steps and sleep.
13. Press **Save profile**.
:: c-targets | Step 11 ; c-targets2 | Step 12 ; c-save | Step 13

To change a plan for this client, or to make a new one, see [make a plan for one client](#client-plan).

### You say hello

14. Press **Message**.
15. Write a short welcome.
16. Press the send button.
:: c-message | Step 14 ; c-send | Steps 15 and 16

### What the client sees now

:: c-today | Today, with the first-week card ; c-train | The training plan ; c-chat | Your message

## A normal day {#flow-day}

| Who | Does what | Sees | Emails and alerts |
|---|---|---|---|
| Client | Trains, eats, taps what is done | The page Today | Reminders, if the client chose them. At most 2 a day, plus meals |
| You | Look at Overview, answer messages | Who needs you, the most urgent first | One email in the morning, only when something is waiting. Notifications for messages and health |

### The client's day

1. The client opens **Today** and starts the workout.
2. Presses **Mark done** when the workout is finished.
3. Presses **All followed** when all meals went as planned. The arrow opens the single meals.
4. Presses **All taken** for the supplements.
5. Presses **Add** and types the steps.
6. Presses **+500 ml** for each half litre of water.
:: d-today | Step 1 ; d-list | Steps 2 to 4 ; d-steps | Steps 5 and 6

### Your day, about ten minutes

1. Open **Overview**. Begin at the top: the most urgent client comes first. Press **Open**.
2. Or press the bell at the top. It lists the same things.
3. Open **Check-in reviews** and answer what is waiting.
4. Open **Messages** and choose a client with a new message.
5. Write your answer and send it.
:: d-overview | Step 1 ; d-reviews | Step 3 ; d-messages | Step 4

:: d-answer | Step 5 ; w-mail-daily | The morning email

i The morning email holds only numbers, no names and no health details. When nothing is waiting, no email comes.

## The weekly check-in {#flow-checkin}

Only Elite clients have a weekly check-in. You choose the day in the client's targets.

| Who | Does what | Sees | Emails and alerts |
|---|---|---|---|
| Client | Sends the check-in, one or two minutes | "Weekly check-in" on Today and under Coach | A reminder on the day, if the client chose it |
| You | Read it and answer | "Check-in to review" on Overview | Notification to you: "A check-in is ready for your review." |
| Client | Reads your answer | The answer in the check-in | Notification to the client: "Your check-in has been reviewed." |

### The client sends it

1. The client opens **Weekly check-in**. The numbers of the week are already filled in.
:: e-today | It is also on Today ; e-coach-tab | Step 1 ; e-week | The week, filled in

2. Chooses how the week felt.
3. Checks the weight.
4. Adds photos, if wanted.
:: e-feeling | Steps 2 and 3 ; e-photos | Step 4

5. Writes a note, if wanted.
6. Presses **Send check-in**.
:: e-send | Steps 5 and 6 ; e-sent | It is sent

### You answer it

7. On **Overview** press **Check-in reviews**.
8. Press **Review** next to the client.
:: e-overview | Step 7 ; e-list | Step 8 ; e-review | The check-in

9. Write your answer.
10. Press **Send reply**.
:: e-review2 | More of the check-in ; e-reply | Steps 9 and 10 ; e-answer | What the client sees

## Renewal, package change and refund {#flow-renew}

The website and the portal count the days for you. You only decide when something is not clear.

| What happens | What the portal does | What you do | Email to the client |
|---|---|---|---|
| Same package again | Adds the days after the last day | Nothing | "Your coaching access is extended" |
| Bigger package | Starts today. Paid days that are left become days of the new package | Give the plans that are new | "Your new coaching package" |
| Smaller package | Starts after the days that are left | Nothing | "Your next coaching package" |
| The portal is not sure | Waits for you | Decide on Overview | "We are preparing your coaching access" |
| Full refund | Takes back the unused days of that order | Nothing | "Your refund for order ... and your coaching access" |
| Partial refund | Waits for you | Decide on Overview | None. Write to the client yourself |

- You get an email each time: "New sale", "Refund: ..." or "Partial refund on ...". For another package, or when the portal is not sure, "Coaching portal: action needed" comes too.
- Every change is written in **History of access** on the client's page.

### The client renews

1. The client presses **Renew** in the email that comes before the last day.
2. Chooses how long.
3. Checks the details and presses **Place order**, then pays.
:: g-mail-ending | Step 1 ; f-duration | Step 2 ; f-place | Step 3

:: f-thanks | The order is paid ; f-mail-renewed | The client's email ; f-history | You see it in History of access

### The client buys a bigger package

In this example the client moves from Starter to Elite. The money for the unused days becomes extra Elite days. The days need nothing from you, but the new package has food: the client shows "Needs a nutrition plan".

1. Open the client, press **Choose a plan** and give a meal plan. Check the supplements and the check-in day too.
:: f-mail-changed | The client's email ; f-changed | History of access: the credit ; f-needs | Step 1

### The client buys a smaller package

The new package waits until the days of the bigger one are used.

1. If the client wants it today, open **Package and access** and press **Switch now**. The window shows what the unused days are worth. Check it and save.
:: f-mail-later | The client's email ; f-next | Step 1 ; f-switch | The window

### An order waits for you

Sometimes the portal does not guess. Reasons are, for example: only the contact email matches, two clients use the same email, the client is archived, or some days that are left have no recorded payment because you gave them by hand.

1. On **Overview**, under **Orders and refunds waiting for you**, press **Decide**.
2. Choose what the order is for: this client, a new client or nothing. For a client, choose how it starts: now, after the days that are left, or only add the days.
3. Press the button to save. The client gets the email about ten minutes later.
:: f-waiting | Step 1 ; f-decide-how | Steps 2 and 3 ; f-decided | History of access

### You give money back

You refund in Stripe: see [refunds in Stripe](#web-refund). The portal hears about it within a minute.

- **Full refund:** the unused days of that order are taken away. Access never ends before midnight of the same day.
- **Partial refund:** you decide.
:: f-mail-refunded | Full refund: the client's email ; f-refunded | Full refund: History of access

1. For a partial refund, press **Decide** on **Overview**.
2. The portal suggests how many days belong to the money. Change the number if you like.
3. Press **Take back the days**. Or press **Leave the access as it is**.
:: f-refund-waiting | Step 1 ; f-refund-decide | Step 2 ; f-refund-take | Step 3

## Emails before access ends, and the 14-day start rule {#flow-emails}

### Before the last day

| When | Who gets it | What |
|---|---|---|
| 14 days, 7 days and 2 days before the last day | Client, by email between 9:00 and 21:00 their time | "Your coaching access ends in ... days", with a **Renew** button |
| 7 days and 1 day before | You, as a notification | "Client access is ending soon." |
| The last 7 days | You, on Overview | The client with "Access ends in ... days" |

- The emails go to the recovery email of the client. A client added by hand needs one: see [login help](#client-login).
- A client who has already renewed gets no more of these emails.
- **Renew** opens the page of the same package. The new days are added to the same account.
:: g-mail-ending | The email with the Renew button

### The 14-day start rule

The days of a new client start on the day the client chooses a password. A client who waits too long still starts.

| Day after the payment | What happens |
|---|---|
| Day 0 | The setup email. The link works for 48 hours |
| Days 3, 7 and 12 | A reminder with a new link that works for 7 days |
| Day 14 | The days start by themselves. The client gets "Your coaching access has started" |

You see the date on the client's page, under **Package and access**: "Starts by itself".
:: g-starts | The date on the client's page ; g-mail-setup | A reminder ; g-mail-started | Day 14

i After day 14 the client can still choose a password and use the days that are left.

## A client leaves {#flow-leaves}

| You want to | Do this | The client sees |
|---|---|---|
| Let it end | Nothing. Access ends after the last day | A page that says the access has ended |
| Stop for some weeks | Pause | "Your account is temporarily paused" |
| Close it but keep everything | Archive | "Your account has been archived" |
| Erase it for good | Delete client and all data | Cannot sign in any more |

No email goes out in any of these cases. Write to the client first.

### Pause or archive

1. Open the client, then **Package and access**.
2. Press **Edit**.
3. Set **Status** to **paused** or **archived**.
4. Press **Save profile**.
5. You find the client again under **Paused** or **Archived**.
:: h-edit | Steps 1 and 2 ; h-pause | Step 3 ; h-pause-save | Step 4

:: h-paused-list | Step 5 ; h-paused | What the client sees

- To start again, set **Status** back to **active**. The plans are still there.
- A pause does not stop the days. If the client gets the time back, use [Add days](#access-history).

### Delete for good

! This cannot be undone. Photos, messages, check-ins, health answers and the client's own plans are erased. Invoices stay. Orders on the website stay too.

1. Open the client, then **More**.
2. Press **Login and recovery email**.
:: h-login | Steps 1 and 2 ; h-plans | The window names the plans that go too

3. Type the client's name exactly as shown.
4. Press **Delete client and all data**.
:: h-delete | Steps 3 and 4 ; h-gone | The client is gone

- Templates and plans that other clients use always stay.
