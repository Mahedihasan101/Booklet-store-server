const express = require('express')
const cors = require('cors');
const app = express();
require('dotenv').config();
const { MongoClient, ServerApiVersion } = require('mongodb');

const port =process.env.PORT || 3000

// middleware
app.use(express.json());
app.use(cors());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.s207qed.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
  

    const db = client.db('booksDB')
    const booksCollection = db.collection('books')

    // Save a plant data in db
    app.post('/books',async(req,res)=>{
      const bookData = req.body
      console.log(bookData)
      const result = await booksCollection.insertOne(bookData)
      res.send(result)
    })

    // get all books from db
    app.get('/books',async(req,res)=>{
      const result = await booksCollection.find().toArray()
      res.send(result)
    })






    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);






app.get('/', (req, res) => {
  res.send('wellCome Booklet Store!')
})

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})
