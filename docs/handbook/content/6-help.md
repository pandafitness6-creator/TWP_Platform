# When something goes wrong {#help}
Find the problem, do the steps from top to bottom, and stop when it works.

## A client got no email {#help-email}

1. Ask the client to look in the spam folder and to search for "Train With Panda".
2. Check the email address: open the order on the website and look at **Customer**.
3. The address is right: press **Send a new setup link** in the box **Coaching portal**. See [help from the order page](#web-order-portal).
:: w-order-portal | The box "Coaching portal"

- **The address is wrong:** the account belongs to the wrong address. Write down the order number and call your developer. Do not add the client a second time.
- **You added the client by hand:** the portal sends no email. Send the access details yourself: see [login help](#client-login).
- **No Renew email:** check that the client has a recovery email: see [login help](#client-login).
- **Nobody gets emails:** you also get no "New sale" and no "Admin sign-in" email. Call your developer.

## A client forgot the password {#help-forgot}

The client can solve this alone in two minutes. The client needs the email address that you have as the recovery email.

1. On the sign-in page the client presses **Forgot password?**
2. Types the email address.
3. Presses **Email me a link**.
:: k-forgot | Step 1 ; w-reset1 | Steps 2 and 3

4. Opens the email and presses the button. The link works for 60 minutes and only once. The email also shows the username.
5. Chooses a new password and types it twice.
6. Saves it and signs in.
:: w-mail-reset | Step 4 ; w-reset2 | Steps 5 and 6 ; w-reset3 | It worked

- **No email comes:** open the client in the portal and check the recovery email. Correct it, and the client tries again.
- **It is urgent:** press **Issue new start password** and send it to the client yourself: see [login help](#client-login).
- A paused or archived client gets an email that asks to contact you, without a link.

## You forgot your own password {#help-coach-password}

| Which login | What to do |
|---|---|
| Website admin | Press **Forgot your password?** on the sign-in page: see [forgot the admin password](#web-password) |
| Website admin, phone lost | Use a recovery code: see [forgot the admin password](#web-password) |
| Portal | Call your developer. For safety there is no link for the coach's account, because it opens every client's data. You get a temporary password by phone and choose your own when you sign in |

## The end date is wrong {#help-date}

1. Open the client and then **Package and access**.
2. Read **History of access**. It says who changed the date, when and why.
3. Correct it with **Add days**, **Change the last day** or **Undo the last change**: see [history of access](#access-history).
:: k-access2 | The buttons above the history

| What you see | Why |
|---|---|
| More days than you sold | The client renewed early, or had paid days left from another package |
| Fewer days than expected | A refund took days back |
| No end date for a new client | The client has not chosen a password yet. The days have not started |
| The client paid but no days were added | The order waits for you on Overview, or was paid with another email address |

## No notifications {#help-push}

Check these on the phone, one after the other.

1. On an iPhone: open the portal from the Home Screen icon, not from Safari. See [the Home Screen](#open-both).
2. In the portal open **Settings**, then **Notifications**, and check that they are turned on for this device.
3. In the phone's own settings, check that notifications are allowed for the portal or for the browser.
4. Check that the phone is not in silent, focus or "do not disturb" mode.
5. Still nothing: press **Turn off on this device**, then turn them on again.
:: p-notify | The client's page ; o-set-push | Your page

- Each phone and each laptop must be turned on once.
- Reminders wait at night, during a pause and on a finished Busy Day. A client gets at most two a day, plus meals.
- A notification never says what it is about in detail. This protects the client's privacy.

## A client cannot sign in {#help-signin}

| The client sees | What it means | What you do |
|---|---|---|
| Wrong username or password | A typing mistake, or the start password was already changed | Use [Forgot password?](#help-forgot) |
| Your access has expired | The last day has passed | The client buys again, or you [add days](#access-history) |
| Your account is temporarily paused | You paused the client | Set the status to **active**: see [package and access](#client-package) |
| Your account has been archived | You archived the client | Set the status to **active** |
| The link has expired or was used | The setup link works once and for 48 hours | [Send a new setup link](#web-order-portal) |

## Paid, but no account {#help-paid} @portal

1. On the website open **Orders** and find the order. Is it **Paid**? If not, no money arrived.
2. Read the box **Coaching portal**. It says in words what happened and what to do.
3. Look at **Overview** in the portal. The order may wait for your decision.
4. Do what the box says, for example press **Retry now**.
:: w-order | The order ; f-waiting | An order that waits on Overview

! Do not add the client by hand while the website is still trying. The client would then have two accounts.

## Something is not saved or looks old {#help-save}

1. Check the internet connection.
2. In the portal press your profile picture and then **Refresh saved data**.
3. Close the portal completely and open it again.
4. Sign out and sign in.

- **A form does not save:** look for a field with a message, for example an empty name.
- **You changed a plan and the client does not see it:** check that the plan is **Published** and given to this client. Then ask the client to open the portal again.
- **You see "changed on another device":** refresh first, then make your change again.

## Who to contact {#help-contact}

| Problem | Who |
|---|---|
| A question about training, food, a refund or a date | You decide. The portal shows the facts |
| A payment, a payout or a dispute | Stripe support, from your Stripe account |
| Nobody gets emails, the website or the portal does not open, "action needed" that you do not understand | Your developer |
| Somebody else may know your password | Change it at once. Then tell your developer |
| A client reports pain, an illness or a new medicine | Talk to the client. Send the client to a doctor when needed. The portal is not for emergencies |

Tell your developer these five things: what you did, what you saw, the time, the order number or the client's username, and a screenshot. **Never send a password, a code or a client's health details.**

| Your contacts | Name | Phone or email |
|---|---|---|
| Developer | | |
| Hosting of the website | | |
| Accountant | | |

===

## Your checklist {#checklist}

<div class="check">
<div><h3>Every day (10 minutes)</h3><ul>
<li><span>Open <b>Overview</b> in the portal</span></li>
<li><span>Decide <b>Orders and refunds waiting for you</b></span></li>
<li><span>Open everybody with a <b>health</b> reason first</span></li>
<li><span>Answer all <b>Messages</b></span></li>
<li><span>Answer new <b>check-ins</b></span></li>
<li><span>Set up new clients: read the intake, choose plans and targets, set the status to <b>active</b></span></li>
<li><span>Say hello to one client who has gone quiet</span></li>
<li><span>Website: answer new <b>Enquiries</b> and <b>Meeting Requests</b></span></li>
<li><span>Read emails with "action needed"</span></li>
</ul></div>
<div><h3>Every week (30 minutes)</h3><ul>
<li><span>Check-in day: every Elite client has an answer</span></li>
<li><span>Look at clients in <b>yellow</b> and adapt the plan or the targets</span></li>
<li><span>Look at clients whose access <b>ends soon</b> and write to them</span></li>
<li><span>Look at <b>New</b> clients: have they signed in and finished the intake?</span></li>
<li><span>Add a new plan, recipe or guide if clients need one</span></li>
<li><span>Website: look at <b>Orders</b> of the week, also failed and disputed ones</span></li>
<li><span>Website: check the green bar, prices and opening hours</span></li>
<li><span>Website: look at <b>Login History</b>. Was every sign-in yours?</span></li>
</ul></div>
<div class="wide"><h3>Every month</h3><ul>
<li><span>Compare the payouts in Stripe with your orders</span></li>
<li><span>Archive clients who left. Delete those who asked for it</span></li>
<li><span>Export your data: Settings, <b>Saved data</b>, <b>Export data</b>. Keep the file in a safe place, because it holds private data</span></li>
<li><span>Publish one blog post or one client result, with the client's written consent</span></li>
<li><span>Check that your recovery codes are still where you put them</span></li>
</ul></div>
</div>
