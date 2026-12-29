# WeeklyShop

A personal recipe library that remembers what you cook. It runs on your own computer, with no account, no subscription and no paid services.

## What it does

- Imports recipes from a web link, a pasted caption, or by hand
- Keeps your own notes, tags and favourites with each recipe
- Logs each time you make something, and sorts by what you haven't made for longest
- Plans one or two weeks of meals from your recipes, favouring what you haven't had lately
- Builds a shopping list with amounts scaled to the people eating, converted to metric and grouped by aisle
- Marks allergens and foods you avoid, and leaves them out of plans

Planned: a food-variety view and new recipe suggestions.

Allergen marking looks for words in the ingredients and can miss things. Always check the recipe and the packets.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer. There is nothing else to install.

On Windows, double-click `Start WeeklyShop.cmd`. On any system:

```
npm start
```

Then open http://localhost:4321. Set `PORT` to use a different port.

### On your phone

Run `npm run start:phone` (or `Start WeeklyShop (phone access).cmd`) and open the address it prints. Your phone must be on the same Wi-Fi and the computer must stay on. There is no password, so only do this on a network you trust.

## Importing from links

| Source | What to expect |
|---|---|
| Recipe websites | Works on sites that publish standard recipe data. Some sites block apps. |
| YouTube, TikTok | Works when the recipe is written in the description or caption. |
| Instagram, Facebook | Not readable by apps. Copy the caption and use "Paste text". |

You always see the result before it is saved.

## Your data

Everything is stored in `data/weeklyshop.db`. To back up, close the app and copy that file. It is excluded from git.

## Tests

```
npm test
```

## Licence

[MIT](LICENSE)
