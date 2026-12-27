// All candles in the shop. Used by the website, the app, the owner app and the order API.
// Prices and stock changed in the owner app are applied on top of these.
const PRODUCTS=[
 {id:'p17',isNew:true,name:'Chakras',fam:'Sculptural',price:199,tint:'#efe4d2',imgs:['img/p17.jpg'],desc:'Hand poured soy wax daisy flower candle, presented on a SOL.16 gift card. Weight 21 g. Available in all colours. Price is for 1 piece.',opts:{size:[{n:'21 g',price:199}],color:['Peach','Red','Orange','Yellow','Green','Blue','Indigo','Violet']}},
 {id:'p16',isNew:true,name:'Soleil Bloom',fam:'Jar candles',price:699,tint:'#efe4d2',imgs:['img/p16.jpg'],desc:'Soy candle in a clear glass jar, topped with a hand made sunflower and scented with warm Arabian oud. Weight 500 g, height 6 cm, diameter 9 cm. Colour: ivory. Price is for 1 piece.',opts:{size:[{n:'6 cm high, 9 cm wide',price:699}],color:['Ivory']}},
 {id:'p15',isNew:true,ar:'822/1174',name:'Winter Forest Christmas Tree',fam:'Sculptural',price:399,tint:'#2e2a22',imgs:['img/p15.jpg'],desc:'Layered Christmas tree candle, 9 cm. Available in forest green and sage green.',opts:{size:[{n:'9 cm',price:399}],color:['Forest Green','Sage Green']}},
 {id:'p14',isNew:true,name:'Aurora Swirl',fam:'Sculptural',price:249,tint:'#e9dccd',imgs:['img/p14.jpg'],desc:'Swirled soy candle, 9 cm. Available in sage green, blush marble and ivory white. Price is for 1 piece.',opts:{size:[{n:'9 cm',price:249}],color:['Sage Green','Blush Marble','Ivory White']}},
 {id:'p13',isNew:true,name:'Dawn Pillars',fam:'Sculptural',price:699,tint:'#eadfd3',imgs:['img/p13.jpg'],desc:'Tall ribbed pillar candle with a fluted base, in two sizes. Available in red, white and sandstone.',opts:{size:[{n:'Small 20.1 cm',price:699},{n:'Medium 25.1 cm',price:799}],color:['Red','White','Sandstone']}},
];
if (typeof module !== 'undefined') module.exports = PRODUCTS;
