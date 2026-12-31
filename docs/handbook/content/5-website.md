# The website {#website}
Everything you do in the website's private admin area: orders, prices, products, articles, messages and settings.
Sections with the green label also change something in the portal.

## Sign in {#web-signin}
> the private admin address that you got from your developer

1. Type your email and your password.
2. Press **Continue**.
3. Open the code app on your phone and type the 6-digit code.
4. Press **Verify**.
:: w-signin | Steps 1 and 2 ; w-code | Steps 3 and 4

- You are signed out after 30 minutes without doing anything.
- After 5 wrong passwords the sign-in is closed for 15 minutes. You get an email about it.
- You get an email "Admin sign-in" every time somebody signs in. If it was not you, change the password at once and tell your developer.

## The first sign-in: the code app {#web-2fa}

You do this once. You need a code app on your phone, for example Google Authenticator or Microsoft Authenticator.

1. Scan the square code with the app, then type the 6-digit code that the app shows.
2. Press the button to go on.
3. Copy the recovery codes to a safe place, for example your password manager. Then press **Continue**.
:: w-2fa-set | Steps 1 and 2. The secret code is made unreadable here ; w-2fa-codes | Step 3. The recovery codes are made unreadable here

! A recovery code lets you in when you lose your phone. Each one works once. Never send them to anybody.

## Forgot the admin password {#web-password}

1. On the sign-in page press **Forgot your password?**
2. Type your admin email and press **Send reset link**.
3. Open the email, press the button and choose a new password. The link works for 30 minutes.
:: w-forgot | Step 1 ; w-forgot2 | Step 2

- **Lost your phone?** On the page with the code, press **Lost your phone? Use a recovery code**.
- No phone and no recovery code: call your developer.

## The dashboard and the menu {#web-dashboard}

The dashboard shows the orders of today, the money of this month, new enquiries and new meeting requests. Press a number to open the list.
:: w-dashboard | The dashboard on a laptop. The menu is on the left

On a phone, or in a small window:

1. Press the three lines to open the menu.
:: w-menu-btn | Step 1

### Alerts while the page is open

1. Press **Alerts** at the top.
2. Turn on a sound or browser notifications. The page looks for new messages, meetings and payments every 30 seconds.
:: w-alerts | Steps 1 and 2

- **View all** next to "Recent sign-ins" opens the login history.
- **Sign out** is at the top right. Press it when you use a shared computer.

:: w-menu | The menu

## Find an order {#web-orders}
> Orders

1. Choose a status, if you want: paid, pending, failed, expired, refunded, late payments or disputed.
2. Or type an order number, an email or a name.
3. Press **Filter**.
4. Press **Open** next to the order.
:: w-orders | Steps 1 to 3 ; w-orders-open | Step 4

| Status | What it means |
|---|---|
| Pending | The visitor went to the payment page but has not paid yet |
| Paid | The money is there |
| Failed or Expired | No payment. Nothing was sold |
| Refunded | All the money went back |
| Late payments | Paid after the order had already expired. This is not a problem: the order is paid |
| Disputed | The card holder's bank asks for the money back |

## Read an order {#web-order}

The order page shows the items, the payment, the coaching portal and the customer. Press the email address or the phone number to write to the customer.
:: w-order | The top of an order ; w-order-people | The customer

i An order can never be changed or deleted. It is your proof of the sale.

## Help a client from the order page {#web-order-portal} @portal
> Orders, open the order, box "Coaching portal"

The box shows how far the account is: the username, when the email was sent and how long the link works.

1. The client has no email, or the link is too old: press **Send a new setup link**.
2. Tick **Yes, replace the current link**. The old link stops working.
3. Press **Send new link**. The email goes out within a minute or two.
:: w-order-portal | Step 1 ; w-order-resend | Steps 2 and 3

| Button | When to press it |
|---|---|
| Send a new setup link | The client did not get the email, or the link has expired |
| Retry now | The box says "What to do: ... press Retry now" |
| Start now | The order is paid, but the box says that no signup was recorded |
| Mark resolved | You solved it by hand, for example you added the client yourself |

i When something needs you, the box says in words what to do. You also get the email "Coaching portal: action needed".

## Help a customer with a download {#web-downloads}
> Orders, open the order, box "Downloads"

A customer who bought a PDF gets the email "Your downloads". Each file can be downloaded 20 times.

1. The email is lost: press **Resend download email**.
2. The link was shared with others: press **Send a new link**. The old link stops working.
3. **Revoke** stops one file. **Allow again** opens it.
:: w-downloads | Steps 1 and 2 ; w-downloads2 | Step 3

- **Reset count** appears after the first download. It sets the number of downloads back to zero.
:: w-pdf-page | The customer buys a PDF ; w-pdf-thanks | The order is paid ; w-mail-downloads | The email with the download

## Give money back in Stripe {#web-refund} @portal

There is no refund button on the website. You refund in Stripe, and the website and the portal hear about it by themselves.

1. Open the order on the website and find the payment number under **Status**. It starts with "pi_". Press it: Stripe opens the payment.
2. Sign in to Stripe.
3. Press **Refund** at the top of the payment.
4. For a full refund, leave the amount as it is. For a partial refund, type the amount.
5. Choose a reason and confirm.
:: w-order-status | Step 1: the payment number

| Refund | On the website | In the portal | Emails |
|---|---|---|---|
| Full | The order is marked "Refunded". Download links stop working | The unused days of this order are taken away | To you and to the client |
| Partial | The order stays "Paid" | Nothing changes until you decide on Overview | To you only |

! Do not remove the days by hand after a full refund. The portal has already done it. Look at **History of access** if you want to check.

i How long the money needs to arrive depends on the client's bank. Stripe shows the date.

## A client's bank asks for the money back {#web-dispute} @portal

This is called a dispute. You get the email "Payment disputed" with a date.

1. Open the link in the email. It opens the dispute in Stripe.
2. Send your proof there before the date in the email. The email lists what the website knows: the accepted terms, the payment time and whether the client used the portal.
3. Wait for the bank's decision.

- If you win, nothing changes for the client.
- If you lose, you get the email "Dispute lost", and the portal asks you under **Orders and refunds waiting for you** what to do with the days.
- Without an answer the dispute is lost.

## Change a price {#web-prices} @portal
> Coaching Tiers, press Edit, box "Prices and durations"

The three tiers are Starter, Pro and Elite. Each one has four durations: 1, 3, 6 and 12 months.
:: w-tiers-laptop | The page Coaching Tiers

1. Type the new price in the row of the duration. Each currency has its own field.
2. Press **Save changes** at the bottom.
:: w-tier-prices | Step 1 ; w-tier-save | Step 2

- **Published** puts a duration on sale. Without the tick nobody can buy it.
- An empty price means: not for sale in that currency. A zero means free.
- The new price counts for new orders. Paid orders do not change.
- The portal uses the paid price to work out what unused days are worth when a client changes the package.

## Change the text and picture of a tier {#web-tier}
> Coaching Tiers

1. Press **Edit** next to the tier.
2. Change the name.
3. Change the tagline, the closing heading or the label.
:: w-tiers | Step 1 ; w-tier-top | Steps 2 and 3

4. Write the lines under **For you if**: who this tier is for.
5. Tick the modules that are included.
:: w-tier-lines | Step 4 ; w-tier-modules | Step 5

6. **Published** shows the tier on the website.
7. **Highlight this card** gives it a green border and a badge, for example "Most Popular". Below that you can choose a picture.
8. Press **Save changes**.
:: w-tier-publish | Steps 6 and 7

! The ticks under "Modules" are only text on the website. They do not change what the client sees in the portal. That depends on the package: see [packages in the portal](#packages).

! Do not press **Delete** on a tier. To stop selling it, take the tick from **Published**.

i Drag the dots next to a tier to change the order.

## Change the text of a module {#web-modules}
> Coaching Tiers, button "Modules"

A module is one line of what a client gets, for example "Training plans". All three tiers use the same text.

1. Press **Edit** next to the module.
2. Change the paragraph.
3. Press **Save module**.
:: w-modules | Step 1 ; w-module | Steps 2 and 3

## Check the link to the portal {#web-mapping} @portal
> Coaching Tiers, box "Coaching portal mapping"

This box shows the twelve packages that the portal knows. It is there to look at, not to change.

- **Published** or **Hidden**: this package is on sale or not.
- A red label: something is wrong. Read the line below it and tell your developer.
- **Restore missing packages** appears when a package was deleted. It brings the package back, hidden and without a price. Then fill in the price.
:: w-mapping | All twelve are in place

## Sell something that is not a tier {#web-packages}
> Packages

Use this for something like a single video call. It does not make a portal account.

1. Press **Add package**.
2. Type the name.
3. Write one or two sentences.
4. Type the price.
5. Type the duration.
:: w-packages | Step 1 ; w-package1 | Steps 2 and 3

:: w-package2 | Steps 4 and 5 ; w-package3 | Steps 6 and 7

6. Tick **Published** to show it.
7. Choose what the button does: **Buy now**, or **Book a call first**.
8. Press **Add package**.
:: w-package4 | Step 8

- **Edit** and **Delete** are next to the package in the list. The packages of the three tiers are in the same list. **Edit** opens their tier.

## Sell a PDF {#web-products}
> Shop Products

1. Press **Add product**.
2. Type the name.
3. Choose **Digital download (PDF)**. Write a short and a full description below.
:: w-products | Step 1 ; w-product1 | Steps 2 and 3

4. Choose the PDF file, up to 20 MB.
5. Add one or more pictures. The first one is the main picture.
6. Type the price.
:: w-product2 | Steps 4 and 5 ; w-product3 | Step 6

7. Tick **Published in the shop**.
8. Press **Add product**.
:: w-product4 | Steps 7 and 8

### Change or remove a product

1. **Edit** opens the product again.
2. **Delete** removes it. A product that somebody bought cannot be deleted. Take the tick from **Published in the shop** instead.
:: w-product-row | Steps 1 and 2

i Drag the dots next to a product to change the order in the shop. **Featured on the home page** shows it there too.

## Show a client's result {#web-results}
> Transformations

1. Press **Add transformation**.
2. Type the name to show, the duration and the result. Leave the name empty to show "Anonymous".
:: w-results | Step 1 ; w-result1 | Step 2

3. Choose the before photo.
4. Choose the after photo.
5. Tick **Published on the Results page**. **Featured on the home page** shows up to three results there.
6. Tick that the client agreed. Without this tick it cannot be saved.
7. Press **Add transformation**.
:: w-result2 | Steps 3 and 4 ; w-result3 | Steps 5 to 7

! Only publish photos of clients who said yes in writing. Photos in the portal are private and never appear on the website by themselves.

- To change or remove a result, press **Edit** or **Delete** in the list.

## Write a blog post {#web-blog}
> Blog

1. Press **New post**.
2. Type the title.
3. Write the excerpt: one or two sentences for the list and for search engines.
4. Write the article. The buttons above the text make headings, bold text, lists, links and pictures.
:: w-blog | Step 1 ; w-post1 | Steps 2 and 3

:: w-post2 | Step 4 ; w-post3 | Steps 5 and 6

5. Tick **Published**. Without the tick it stays a draft. A date in the future publishes it on that day.
6. Choose a category. Tags are optional.
7. Choose a wide picture for the cover.
8. Press **Save post**.
:: w-post4 | Step 7 ; w-post5 | Step 8

- To change or remove a post, press **Edit** or **Delete** in the list. **View** shows it on the website.

## Blog categories {#web-categories}
> Blog, button "Categories"

1. Type the name.
2. Press **Add**.
:: w-categories | Steps 1 and 2

- To rename one, change the name in its row and press **Save**.
- **Delete** removes only the category. Its posts stay.

## Terms, privacy and refund policy {#web-pages}
> Pages

1. Press **Edit** next to the page.
2. Change the text.
3. Press **Save page**.
:: w-pages | Step 1 ; w-page | Step 2 ; w-page2 | Step 3

! Buyers accept these texts when they order. Ask a lawyer before you change them.

## The page "How It Works" {#web-how}
> How It Works

1. **Add step** makes a new step.
2. **Edit** opens a step.
3. Change the text. `{access_time}` and `{portal_name}` are filled in from the settings.
4. Press **Save step**.
:: w-how | Steps 1 and 2 ; w-step | Steps 3 and 4

### The questions and answers

1. **Add question** makes a new one. **Edit** opens one.
2. Change the answer.
3. Press **Save question**.
:: w-how2 | Step 1 ; w-faq | Steps 2 and 3

- Drag the dots to change the order. **Delete** removes a step or a question.

## Answer an enquiry {#web-enquiries}
> Enquiries

A visitor writes on the contact page. The visitor gets "We have received your message", and you get "New enquiry".
:: w-contact | What the visitor sees

1. Press **Open** next to the enquiry.
2. **Reply by email** opens your mail app with the address filled in.
3. **Message on WhatsApp** opens a chat. You see it when the visitor gave a phone number.
:: w-enquiries | Step 1 ; w-enquiry2 | Steps 2 and 3

4. Set the status to **Replied**.
5. Press **Save status**.
6. Write notes for yourself, if you like. The visitor never sees them.
7. **Delete** removes the enquiry and the visitor's details for good.
:: w-enquiry3 | Steps 4 and 5 ; w-enquiry4 | Steps 6 and 7

:: w-enquiry | The enquiry

## Confirm a meeting {#web-meetings}
> Meeting Requests

A visitor asks for a free call with the form "Start Consulting" and proposes up to three times.
:: w-visit-tier | 1. The visitor opens the form ; w-visit-form | The form ; w-visit-form2 | 2. The visitor sends it

1. Press **Open** next to the request.
2. Choose one of the visitor's times, or **Another time**.
3. Choose the length.
:: w-meetings | Step 1 ; w-meeting2 | Steps 2 and 3

4. Paste a video link, a phone number or an address.
5. Press **Confirm meeting**. The visitor gets an email with a calendar invite.
:: w-meeting3 | Steps 4 and 5 ; w-meeting | The request

:: w-mail-meeting | The email to the visitor

### Change or cancel it

- To change the time, open the request again, choose the new time and press **Save new time**.
- After the call, set the status to **Completed** or **No-show** and press **Save status**.

1. To cancel, write a short message and press **Cancel meeting**. The visitor gets a polite email.
:: w-meeting-cancel | Step 1

i The website makes no video link. Make one in Zoom, Google Meet or WhatsApp and paste it in step 4.

## Settings: where alerts go {#web-set-alerts}
> Settings, "Notifications"

:: w-settings | The links at the top jump to each group

1. Type the email address where you want sales, enquiries, meetings and security alerts.
2. Type your current password.
3. Press **Save notifications**.
:: w-set-alerts | Steps 1 to 3

i Every group on the settings page has its own **Save** button. Save one group before you change the next.

## Settings: contact, social links and green bar {#web-set-contact}
> Settings, "Contact details", "Social links" and "Site"

1. Fill in phone, WhatsApp, public email, address and opening hours. An empty field is not shown on the website.
2. Press **Save contact details**.
:: w-set-contact | Step 1 ; w-set-contact2 | Step 2

### Social links

1. Paste the links to your pages and press **Save social links**. An empty link shows no icon.
:: w-set-social | Step 1

### The green bar at the top of the website

1. Write one line for each message. Two stars on both sides make words bold. An empty field hides the bar.
2. Press **Save site**. The blog author name is saved with the same button.
:: w-set-site | Steps 1 and 2

## Settings: portal, emails and shop {#web-set-portal} @portal
> Settings, "Coaching portal" and "Coaching portal emails"

1. **Coaching portal** holds the name, the address and the text about the portal on the page How It Works.
:: w-set-portal | Step 1

### The morning email

1. Set the time and the time zone of your daily email.
2. Press **Save coaching portal emails**.
:: w-set-summary | Steps 1 and 2

! The tick boxes under "Shop", "Coaching portal emails" and "Renewals and refunds" were set up by your developer together with the portal. Leave them as they are.

## Settings: meetings and numbers on the pages {#web-set-inbox}
> Settings, "Enquiries & meetings", "Stats" and "Home: Meet Coach Panda"

1. Write how fast you usually reply. The automatic emails use it.
2. Write the goals that visitors can choose in the meeting form, one on each line. Your usual meeting hours are below.
:: w-set-inbox | Steps 1 and 2

### The numbers on the Services page and the home page

1. Type a number, a label and a description for each counter. An empty number hides it. Press the **Save** button of the group.
:: w-set-stats | The counters on the Services page ; w-set-coach | The numbers next to your photo on the home page

! Only write numbers that are true.

## Currencies {#web-currencies}
> Settings, button "Currencies"

1. Change the symbol.
2. **Enabled** shows the currency to visitors. **Chargeable** means that Stripe can take the payment in it.
3. Press **Save** in the same row.
4. To add one, type its three letters, for example GBP, and a symbol.
5. Press **Add**.
:: w-currencies | Steps 1 to 3 ; w-currency-add | Steps 4 and 5

! After you add a currency, fill in its prices on every tier and product first. Then enable it. Something without a price is not shown in that currency.

- Drag the dots to change the order. A currency can only be deleted while nothing has a price in it.

## Security: new recovery codes {#web-security}
> Security, at the top of every page

Do this when you have used most of your recovery codes, or when somebody may have seen them.

1. Type your password.
2. Press **Generate new codes** and save the new codes in a safe place. All old codes stop working.
:: w-security | Steps 1 and 2

## Who did what: the two logs {#web-logs}

**Login History** shows every sign-in and every wrong password, with the time and the place it came from.
:: w-logins | Login History

**Activity Log** shows every change in the admin.

1. Press **View changes** to see the old and the new value.
:: w-activity | Step 1 ; w-activity2 | The change

## All emails the website sends {#web-emails}

| To the client or visitor | When |
|---|---|
| Your receipt for order ... | After every payment |
| Set up your Train With Panda Coaching Portal account | A new client bought a tier, or you pressed "Send a new setup link" |
| Choose your password to start your coaching | 3, 7 and 12 days after the payment, when no password was chosen |
| Your coaching access has started | 14 days after the payment, when no password was chosen |
| Your coaching access is extended | The client renewed |
| Your new coaching package | The client moved to a bigger package |
| Your next coaching package | The client bought a smaller package for later |
| We are preparing your coaching access | The order waits for your decision |
| Your coaching access ends in ... days | 14, 7 and 2 days before the last day |
| Your refund for order ... and your coaching access | After a full refund |
| Reset your Train With Panda Coaching Portal password | The client asked for it |
| Your downloads for order ... | The customer bought a PDF |
| We have received your message | After an enquiry |
| We have received your consultation request | After a meeting request |
| Your consultation is confirmed / has been cancelled | You confirmed or cancelled a meeting |

| To you | When |
|---|---|
| New sale: ... | After every payment |
| Coaching portal: action needed for order ... | Read the email. It says what to do, or that there is nothing to do |
| Refund: order ... refunded in full / Partial refund on order ... | After a refund in Stripe |
| Payment disputed / Dispute lost | A bank asks for the money back, or has decided |
| ... items are waiting in your coaching portal | Once a day, only when something is waiting |
| New enquiry from ... / New meeting request from ... | A visitor wrote to you |
| Admin sign-in / Admin login locked | Somebody signed in, or typed a wrong password 5 times |
| Reset your admin password | You asked for it |
