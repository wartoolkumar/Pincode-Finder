# Pincode-Finder
If your favourite item is out of stock at your pincode, use this extension to see where else can you get it delivered.

HOW TO USE PINCODE FINDER
=========================
Pincode Finder is a Chrome extension. You paste a product link, and it shows which
pincodes (postal codes) the product can be delivered to, in India and 22 other
countries.

Help: wartoolkumar@gmail.com

1. INSTALL
----------
You need Google Chrome on a computer. It doesn't work on a phone.

1. Unzip pincode-finder.zip. Keep the "pincode-finder" folder somewhere permanent,
   because Chrome runs the extension from it.
2. In Chrome, open this address: chrome://extensions
3. Turn on "Developer mode" at the top right.
4. Click "Load unpacked" and choose the "pincode-finder" folder.
5. Click the puzzle icon in Chrome's toolbar and pin "Pincode Finder".

2. CHECK A PRODUCT
------------------
1. Click the Pincode Finder icon in the toolbar.
2. Choose the country.
3. Open the product on the store's site, copy the address, and paste it into
   "Product link". Use the store's site for that country, such as ikea.com/de for
   Germany.
   
3. UPDATE FROM AN OLDER VERSION
-------------------------------
1. Replace the old "pincode-finder" folder with the new one, in the same place.
2. Open chrome://extensions and press the round reload arrow on Pincode Finder.
3. If Chrome has turned it off, switch it back on and accept.
Your saved results stay.

4. Under "Where to look", choose one of these:
     Major cities                   a quick look across the country
     Nearest to my pincode          works outward from your own pincode until it
                                    finds 10 places
     One pincode in every district  a wider look
     Every pincode in one state
     Every pincode in the country   this can take many hours
     Only the pincodes in my own file   see section 4
5. If you like, type your own pincode. It is then checked first, unless you use
   your own file, and results show how far away each place is.
6. Press "Check availability".

The store opens in a background tab or in a small separate window, which closes
when the scan ends. Leave it alone while it works. Don't minimise the small window
or cover it completely, because Chrome stops drawing pages nobody can see. Keep the
Pincode Finder tab open too.

You can press Pause at any time and Resume later, even after closing Chrome.

4. USE YOUR OWN LIST OF PINCODES
--------------------------------
1. Choose the country the pincodes belong to.
2. Click "Upload my own list" above "Where to look", or choose "Only the pincodes in
   my own file" there.
3. Choose your file, or drop it on the page.
4. Press "Check availability". Only the pincodes in your file are checked.

Files that work:
  Excel (.xlsx)   Put the pincodes in a column with a heading such as "Pincode",
                  "ZIP code" or "Postcode". Other columns are ignored. Without such
                  a heading, every cell is searched for pincodes.
  CSV or .txt     The same as Excel.
  PDF             Every pincode in the text is used. A scanned or photographed page
                  can't be read, because it is a picture.

An example of an Excel sheet:
  Pincode   Customer
  110001    Delhi office
  400001    Mumbai shop

Repeated pincodes are checked once. Entries that aren't real pincodes are left out,
and the first few are shown to you. Open "See or edit the list" to see all the codes,
add or delete some, or remove the list. The list is remembered for each country until
you replace or remove it. The file is read on your computer and isn't sent anywhere.

5. READ THE RESULTS
-------------------
- The map shows each checked place. Blue delivers, grey doesn't, orange is out of
  stock. Point at a dot to see its name.
- Click a number tile, such as "Delivers", to choose what the table lists.
- Type in the box above the table to find a place, state or pincode.
- "Download CSV" saves the rows in the table to a file that opens in Excel.
- "Clear results" deletes the results for this product.

6. STORES
---------
India: Flipkart, Croma, Reliance Digital, Vijay Sales, JioMart, Myntra, Nykaa,
  Tata CLiQ, Zepto, Blinkit, IKEA
United States: Target, IKEA
IKEA only: United Kingdom, Canada, Australia, New Zealand, Germany, France, Italy,
  Spain, Netherlands, Poland, Sweden, Switzerland, Austria, Belgium, Ireland,
  Portugal, Japan, South Korea, Denmark, Norway, Finland

7. IF SOMETHING GOES WRONG
--------------------------
The scan paused by itself
  The store stopped answering. Press Resume. If it pauses again straight away, wait
  15 minutes or more. Zepto does this about every five minutes.
"That store isn't supported"
  Check the store list above. Amazon, for example, isn't supported.
"That link didn't open a product page"
  Open the product itself, not a search or category page, and copy that address.
"Took too long to show an answer"
  Bring the store's small window back into view, then press Resume.
"No pincodes were found" in your file
  Check that the right country is chosen. For an old .xls file, open it in Excel and
  save it as .xlsx.
Every answer is "Not available"
  The product may be sold out. Try another product to compare.
Anything else
  Email wartoolkumar@gmail.com with the product link, what you chose under "Where to
  look", and the message you saw. A screenshot helps.

8. GOOD TO KNOW
---------------
- It checks one place at a time, at 1 to 4 seconds each. If the store refuses
  requests, it pauses and tells you.
- Croma, Reliance Digital, JioMart, Tata CLiQ, Blinkit and Target don't say whether
  a product is sold out or just not delivered somewhere. Both show as "Not
  available".
- Zepto and Blinkit deliver from local stores, and stock differs from store to
  store. Each pincode is tested at one point inside it, so the far side of a large
  pincode can have a different answer. Their stock also changes quickly.
- The lists for the UK, Canada, Ireland, the Netherlands, Portugal and Japan hold
  one code for each small area, not every full code. You can still type your own
  full code.
- Some codes are only used for post boxes. Stores say they don't deliver to those.
- The stores' terms may not allow automated checking. Keep scans small, and
  use it signed out (for example in a separate Chrome profile).
- It changes the delivery location in that browser while it runs, and puts it back
  when a scan ends or pauses. Flipkart's is set to your own pincode if you entered
  one. Myntra keeps the last pincode checked until you change it.
- Everything stays on your computer.

9. CREDITS
----------
Postal codes: India Post data from the open-source "indiapins" project,
Copyright (c) 2021-2024 Pawan Kumar Jain, MIT License (see LICENSE-indiapins.txt).
All other countries, and part of the Indian map positions, come from GeoNames
(geonames.org), CC BY 4.0. The lists were shortened and positions adjusted.
PDF files are read with pdf.js, Copyright Mozilla Foundation, Apache License 2.0 (see
vendor/LICENSE-pdfjs.txt).
