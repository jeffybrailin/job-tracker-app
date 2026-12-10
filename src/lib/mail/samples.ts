export const MAIL_SAMPLES = [
  {
    id: "amazon-oa",
    label: "Amazon OA Invite",
    sender: "amazon-university@amazon.com",
    subject: "Online assessment for SDE I — Amazon",
    text: `From: amazon-university@amazon.com
Company: Amazon
Role: SDE I

Hello,

Thank you for applying to Amazon. The next step is a HackerRank online assessment for the SDE I role.
Please complete the assessment within 48 hours. The link expires after that window.

Regards,
Amazon University Recruiting`,
  },
  {
    id: "razorpay-interview",
    label: "Razorpay Technical Interview",
    sender: "talent@razorpay.com",
    subject: "Technical interview — Backend Engineer, Razorpay",
    text: `From: talent@razorpay.com
Company: Razorpay
Role: Backend Engineer

We would like to schedule a technical interview for the Backend Engineer role in Bengaluru.
Please reply with two times this week. The round is 60 minutes on system design and APIs.

Razorpay Talent`,
  },
  {
    id: "atlassian-applied",
    label: "Atlassian Application Received",
    sender: "careers@atlassian.com",
    subject: "We received your application — Frontend Engineer",
    text: `From: careers@atlassian.com
Company: Atlassian
Role: Frontend Engineer

Thank you for applying. We have received your application for Frontend Engineer.
A recruiter will review it. No action is required right now.

Atlassian Careers`,
  },
  {
    id: "stripe-rejection",
    label: "Stripe Rejection",
    sender: "jobs@stripe.com",
    subject: "Your Stripe application",
    text: `From: jobs@stripe.com
Company: Stripe
Role: Backend Engineer

Thank you for your time. We will not be moving forward with your application for Backend Engineer.
This is not a reflection of your ability, and you are welcome to apply again later.

Stripe Recruiting`,
  },
] as const;
