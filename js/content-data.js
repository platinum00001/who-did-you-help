/* Generated from content/*.json. Do not edit by hand.
   Refresh with: node scripts/check-content.js --write */
window.WDYH_CONTENT = {
  "badges": [
    {
      "id": "first",
      "name": "First Deed",
      "detail": "Log your first deed."
    },
    {
      "id": "ten",
      "name": "10 Helped",
      "detail": "Help 10 people. This counts people, not points."
    },
    {
      "id": "week",
      "name": "Helper of the Week",
      "detail": "Log deeds on 3 different days this week. A big number on one day does not earn it."
    }
  ],
  "challenges": [
    {
      "id": "three-days",
      "name": "Three days this week",
      "detail": "On this device only: log a deed on 3 different days this week. A missed week does not erase a longer streak.",
      "distinctDays": 3
    }
  ],
  "config": {
    "defaultTheme": "rtr",
    "themes": [
      "rtr",
      "harbour",
      "night",
      "clubs"
    ],
    "maxPeople": 25,
    "deedsPerDevicePerDay": 10,
    "reportsToHide": 3,
    "helpExpireDays": 14,
    "defaultTown": "Falmouth, MA",
    "facebookLogin": false,
    "pollSeconds": 30
  },
  "deed-types": [
    {
      "id": "Food",
      "label": "Food",
      "defaultNote": "Shared a meal or groceries.",
      "linksToGive": true
    },
    {
      "id": "Ride",
      "label": "Ride",
      "defaultNote": "Gave someone a ride."
    },
    {
      "id": "Listened",
      "label": "Listened",
      "defaultNote": "Sat with someone and listened."
    },
    {
      "id": "Chores",
      "label": "Chores",
      "defaultNote": "Helped with a chore."
    },
    {
      "id": "Donation",
      "label": "Donation",
      "defaultNote": "Gave something that was needed.",
      "linksToGive": true
    },
    {
      "id": "Kindness",
      "label": "Kindness",
      "defaultNote": "Offered a small kindness."
    },
    {
      "id": "Other",
      "label": "Other",
      "defaultNote": "Helped in a practical way."
    },
    {
      "id": "golf-clubs",
      "label": "Golf clubs",
      "defaultNote": "A set of golf clubs found a new home.",
      "peoplePer": 1,
      "unit": "set",
      "unitPlural": "sets",
      "blurb": "Donating or rehoming a set of golf clubs counts as one person helped. Clubs for Love finds a home for the clubs, and the story can stay as quiet as you want.",
      "href": "https://clubsforlove.com/",
      "linkLabel": "Clubs for Love"
    },
    {
      "id": "gave-items",
      "label": "Gave items",
      "defaultNote": "Gave a usable item a new home.",
      "peoplePer": 1,
      "unit": "item",
      "unitPlural": "items",
      "blurb": "Giving something away, or filling a request on Give & Get Cape Cod, counts as one person helped.",
      "href": "https://platinum00001.github.io/give-and-get-cape-cod/",
      "linkLabel": "Give & Get Cape Cod"
    }
  ],
  "feed-types": [
    {
      "id": "all",
      "label": "All"
    },
    {
      "id": "deed",
      "label": "Deeds"
    },
    {
      "id": "handoff",
      "label": "Handoffs"
    },
    {
      "id": "spotlight",
      "label": "Spotlights"
    },
    {
      "id": "help",
      "label": "Help requests"
    },
    {
      "id": "milestone",
      "label": "Milestones"
    }
  ],
  "impact-ladder": {
    "giveUrl": "https://roottorisema.org/give/?ref=wdyh",
    "wishlistUrl": "",
    "intro": "A Food or Donation deed can be a cue to give money directly to Root to Rise, on their own Give page. Deeds and points on this site are not that gift.",
    "rungs": [
      {
        "deeds": 1,
        "text": "One person got a practical hand."
      },
      {
        "deeds": 10,
        "text": "Ten separate moments of help, from ten deeds."
      },
      {
        "deeds": 25,
        "text": "A steady stretch of neighbors showing up."
      }
    ]
  },
  "levels": [
    {
      "id": "start",
      "name": "Getting started",
      "minDeeds": 0
    },
    {
      "id": "neighbor",
      "name": "Neighbor",
      "minDeeds": 1
    },
    {
      "id": "regular",
      "name": "Regular",
      "minDeeds": 5
    },
    {
      "id": "steady",
      "name": "Steady",
      "minDeeds": 15
    }
  ],
  "milestones": {
    "thresholds": [
      100,
      250,
      500,
      1000
    ],
    "headline": "Community just passed {n} people helped",
    "detail": "Counted from deeds on the shared list. This is not a pledge of money."
  },
  "points": {
    "perDeed": 10,
    "perPerson": 1,
    "peoplePointCap": 3,
    "firstOfDay": 5,
    "varietyBonus": 3,
    "weeklyStreakBonus": 5,
    "helperOfWeekDistinctDays": 3,
    "tenPeopleBadge": 10,
    "note": "Points reward separate deeds and weekly consistency. The number of people helped adds very little. Points are not money and do not unlock a donation."
  },
  "profanity": {
    "terms": [
      "asshole",
      "bastard",
      "bitch",
      "bullshit",
      "crap",
      "damn",
      "dick",
      "faggot",
      "fuck",
      "fucking",
      "nigger",
      "nigga",
      "retard",
      "shit",
      "slut"
    ]
  },
  "sites": [
    {
      "name": "Health and Wellness Maps",
      "href": "https://healthandwellnessmaps.com/",
      "note": "The map this log lives on."
    },
    {
      "name": "Who Did You Help?",
      "href": "https://healthandwellnessmaps.com/who-did-you-help/",
      "here": true
    },
    {
      "name": "Clubs for Love",
      "href": "https://clubsforlove.com/",
      "note": "New homes for donated golf clubs."
    },
    {
      "name": "Give & Get Cape Cod",
      "href": "https://platinum00001.github.io/give-and-get-cape-cod/",
      "note": "Usable things, passed along. One item given away counts as one person helped."
    },
    {
      "name": "Root to Rise",
      "href": "https://roottorisema.org/",
      "note": "Recovery cafe and community in Falmouth."
    },
    {
      "name": "Who Did I Help Cape Cod",
      "href": "https://www.facebook.com/profile.php?id=61597095371663",
      "note": "Facebook Page. Login and automatic posting stay off."
    }
  ],
  "sponsors": {
    "meterGoal": 100,
    "honestNote": "This meter counts people helped. It is not a promise of money. No sponsor is confirmed.",
    "sponsors": [
      {
        "id": "slot-1",
        "status": "placeholder"
      },
      {
        "id": "slot-2",
        "status": "placeholder"
      }
    ]
  },
  "strings": {
    "tagline": "Count the people you help. Every deed adds up for Cape Cod.",
    "lede": "A kindness log for Falmouth and the Cape, from Platinum Limo. Your own count stays on this device. The community total is shared when the database is connected.",
    "privacyNote": "Who you helped can stay vague: “a neighbor” is enough. Please don’t add last names, phone numbers, email addresses, or street addresses. That part is kept on this device and is not sent to the shared list.",
    "emergency": "Not for emergencies. Call 911 if someone is in danger. Call or text 988 for a mental health crisis. Dial 211 for local help.",
    "sponsorLine": "Sponsor coming soon",
    "giveLabel": "Give to Root to Rise",
    "feedIntro": "One list: deeds, golf-club handoffs, spotlights, help requests, and milestones.",
    "sampleBanner": "Sample stories are marked Sample, plus anything saved in this browser. They are examples so the page isn’t empty.",
    "remoteBanner": "Live community feed. Deeds that pass the filter show right away. Help requests wait for a coordinator. Spotlights show immediately. Handoffs show only after they are confirmed and the donor opted in.",
    "syncBanner": "The shared list didn’t load. Samples below are not the live total.",
    "loadingBanner": "Loading the community feed…",
    "personalNote": "On this device. Sample stories are not included.",
    "communityLocalNote": "On this device, including sample stories.",
    "communityRemoteNote": "From the shared counter, including deeds that are still held for a look.",
    "helpNote": "Your request shows the need and the town only after a coordinator approves it. It expires after 14 days. Nothing here collects a phone number or email.",
    "spotlightNote": "Spotlights show right away. Links and contact details are removed. Three reports hide a spotlight until an admin looks.",
    "handoffNote": "A handoff shows the town and, only if the donor opted in, a first name or a role such as “in memory of her dad.” No addresses or last names.",
    "pointsExplain": "You earn points for each separate deed, a little extra the first time in a day, a little for trying a new kind of help, and a weekly streak that forgives one missed week. How many people you helped barely changes the points, and is shown on its own.",
    "notMoney": "Points are a personal record of showing up. They are not a donation and they do not raise money.",
    "coordinator": "A coordinator will connect people. This button does not show or send anyone’s contact details.",
    "golfUnit": "One set counts as one person helped."
  }
};
