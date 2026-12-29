# WeeklyShop

A personal recipe library that remembers what you cook. It runs on your own computer, with no account, no subscription and no paid services.

## What it does

- Imports recipes from a web link, a pasted caption, or by hand
- Keeps your own notes, tags and favourites with each recipe
- Logs each time you make something, and sorts by what you haven't made for longest
- Plans one or two weeks of meals from your recipes, favouring what you haven't had lately
- Builds a shopping list with amounts scaled to the people eating, converted to metric and grouped by aisle
- Suggests what you can make from the ingredients you have, and what you would need to buy
- Lets you add sides to a planned dish without counting them as extra meals
- Shows what you have been eating: main foods, fruit and veg, and what is missing
- Marks allergens and foods you avoid, and leaves them out of plans

Planned: suggestions based on what you have not eaten lately.

Allergen marking looks for words in the ingredients and can miss things. Always check the recipe and the packets.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer. There is nothing else to install.

Download or clone this repository, then choose how you want to use the app:

| | Command, run in the project folder | Or, on Windows, double-click | Laptop | Phone |
|---|---|---|---|---|
| **Laptop only** | `npm start` | `Start WeeklyShop.cmd` | Yes | No |
| **Laptop and phone** | `npm run start:phone` | `Start WeeklyShop (phone access).cmd` | Yes | Yes, on the same Wi-Fi |

Run one at a time. Both use the same recipes, so you can switch whenever you like. Keep the window open while you use the app, and press `Ctrl + C` in it to stop.

### On your laptop

Open http://localhost:4321. The Windows launchers open it for you.

To use a different port, set the `PORT` environment variable before starting.

### On your phone

1. Connect your phone to the same Wi-Fi as your laptop.
2. On the laptop, start the **laptop and phone** version.
3. The window lists one or more addresses, such as `http://192.168.1.20:4321`. Type one into your phone's browser, including the `http://`.
4. Optional: use your browser's "Add to Home Screen" to open it like an app.

The laptop must stay on and awake. Its address can change from time to time, so if a saved one stops working, check the window for the current one.

> **There is no password.** Anyone on the same network can open and change your recipes while phone access is on. Use it only on Wi-Fi you trust, never on public or hotel Wi-Fi, and do not open a port on your router for it.

### If your phone can't connect

- **Check the right version is running.** The window should say "On your phone (same Wi-Fi), open one of these". If it doesn't, stop the app and run `npm run start:phone`.
- **Check the firewall on the laptop.** On Windows, set your home Wi-Fi to **Private network** and allow Node.js on private networks. Security software with its own firewall may need Node.js allowed there too.
- **Check both devices are on the same network.** Guest Wi-Fi often stops devices from reaching each other, and a VPN on either device can get in the way.

## Importing from links

| Source | What to expect |
|---|---|
| Recipe websites | Works on sites that publish standard recipe data. Some sites block apps. |
| YouTube, TikTok | Works when the recipe is written in the description or caption. |
| Instagram, Facebook | Not readable by apps. Copy the caption and use "Paste text". |

You always see the result before it is saved.

## Finding recipes online

**What can I make?** can look online for recipes that suit the food you have. It searches three sites that allow it (RecipeTin Eats, The Mediterranean Dish and Taming Twins), reads up to four recipes from each, and links to the original. It only runs when you press the button, and nothing is saved until you check it.

Please check a site's `robots.txt` and terms before adding it to `src/discover.js`. Imported recipes belong to their authors, so keep them for your own use.

## Your data

Everything is stored in `data/weeklyshop.db`. It is excluded from git, so pushing your code does not back up your recipes.

To back up, choose **Back up your recipes** at the bottom of any page. Pick a folder once, ideally one that syncs or is on another drive, and each backup saves a new dated copy there. The folder can only be chosen on the computer that runs the app.

To restore, close the app, move the current `data/weeklyshop.db` somewhere safe, then copy a backup into `data` and rename it `weeklyshop.db`.

## Tests

```
npm test
```

## Licence

[MIT](LICENSE)
