require('dotenv').config();
const express = require('express');
const cors = require('cors');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const bodyParser = require('body-parser');

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Stripe webhook needs raw body
// app.use('/webhook', bodyParser.raw({ type: 'application/json' }));

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASSWORD}@cluster0.s207qed.mongodb.net/?appName=Cluster0`;
const client = new MongoClient(uri, {
  serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
});

async function run() {
  try {
    await client.connect();
    console.log('MongoDB Connected ✅');

    const db = client.db('booksDB');
    const booksCollection = db.collection('books');
    const ordersCollection = db.collection('orders');
    const usersCollection = db.collection('users')


    /* ---------------- BOOKS ---------------- */

    app.post('/books', async (req, res) => {
      const result = await booksCollection.insertOne(req.body);
      res.send(result);
    });

    app.get('/books', async (req, res) => {
      const result = await booksCollection.find().toArray();
      res.send(result);
    });

    app.get('/books/:id', async (req, res) => {
      const result = await booksCollection.findOne({
        _id: new ObjectId(req.params.id),
      });
      res.send(result);
    });
    // Update a book
    app.patch('/books/:id', async (req, res) => {
      try {
        const { id } = req.params;
        const { name, author, price, published, image } = req.body;

        if (!id) return res.status(400).send({ error: 'Book ID is required' });

        const updateDoc = {
          ...(name && { name }),
          ...(author && { author }),
          ...(price !== undefined && { price }),
          ...(published !== undefined && { published }),
          ...(image && { image }),
        };

        const result = await booksCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updateDoc }
        );

        if (result.modifiedCount > 0) {
          res.send({ success: true, message: 'Book updated successfully' });
        } else {
          res.send({ success: false, message: 'No changes made or book not found' });
        }
      } catch (err) {
        console.error('Failed to update book', err);
        res.status(500).send({ error: err.message });
      }
    });


    /* ---------------- ORDERS ---------------- */

    // Create order (PENDING)
    app.post('/orders', async (req, res) => {
      const order = {
        ...req.body,
        status: 'pending',
        paymentStatus: 'unpaid',
        createdAt: new Date(),
      };

      const result = await ordersCollection.insertOne(order);
      res.send(result);
    });

    // Get user orders
    app.get('/orders', async (req, res) => {
      const email = req.query.email;
      const result = await ordersCollection
        .find({ 'customer.email': email })
        .sort({ createdAt: -1 })
        .toArray();
      res.send(result);
    });


    app.get('/orders/:id', async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) }
      const result = await ordersCollection.findOne(query);
      res.send(result)
    })

    // Cancel order
    app.patch('/orders/cancel/:id', async (req, res) => {
      const result = await ordersCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { status: 'cancelled', paymentStatus: 'unpaid' } }
      );
      res.send(result);
    });

    /* ---------------- STRIPE ---------------- */

    // Create checkout session
    // Create checkout session
    app.post('/create-checkout-session', async (req, res) => {
      try {
        const paymentInfo = req.body;

        const session = await stripe.checkout.sessions.create({
          line_items: [
            {
              price_data: {
                currency: 'usd',
                product_data: {
                  name: paymentInfo.name,
                  images: [paymentInfo.image],
                },
                unit_amount: paymentInfo.price * 100,
              },
              quantity: paymentInfo.quantity,
            },
          ],
          customer_email: paymentInfo.customer.email,
          mode: 'payment',


          metadata: {
            orderId: paymentInfo.orderId,
          },

          success_url: `${process.env.CLIENT_DOMAIN}/payment-success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${process.env.CLIENT_DOMAIN}/books`,
        });

        res.send({ url: session.url });
      } catch (error) {
        console.error(error);
        res.status(500).send({ error: error.message });
      }
    });


    app.patch('/payment-success', async (req, res) => {
      try {
        const sessionId = req.query.session_id;
        if (!sessionId) return res.status(400).send({ error: 'Missing session_id' });

        const session = await stripe.checkout.sessions.retrieve(sessionId);
        console.log('Payment status:', session.payment_status);

        if (session.payment_status === 'paid') {
          const orderId = session.metadata.orderId;
          await ordersCollection.updateOne(
            { _id: new ObjectId(orderId) },
            { $set: { paymentStatus: 'paid', status: 'completed' } }
          );
          return res.send({ success: true });
        }

        res.send({ success: false }); // Payment not complete
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: err.message });
      }
    });
    // Cancel order
    app.patch('/orders/cancel/:id', async (req, res) => {
      const result = await ordersCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { status: 'cancelled', paymentStatus: 'unpaid' } }
      );
      res.send(result);
    });

    app.patch('/books/publish/:id', async (req, res) => {
      const { published } = req.body;

      const result = await booksCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { published } }
      );

      res.send(result);
    });


    // Get user payments / invoices
    // Get user invoices
    app.get('/invoices', async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ error: 'Missing email' });

      try {
        const result = await ordersCollection
          .find({ 'customer.email': email, paymentStatus: 'paid' })
          .sort({ createdAt: -1 })
          .toArray();

        res.send(result);
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: 'Failed to fetch invoices' });
      }
    });


    // save or update a user in db
    app.post('/user', async (req, res) => {
      const userData = req.body
      userData.created_at = new Date().toISOString()
      userData.last_loggedIn = new Date().toISOString()
      userData.role = 'customer'

      const query = {
        email: userData.email,
      }

      const alreadyExists = await usersCollection.findOne({ email: userData.email })
      console.log('User Already Exists--->', !!alreadyExists)
      if (alreadyExists) {
        console.log('Updating user info.....')
        const result = await usersCollection.updateOne(query,{$set:{
          last_loggedIn:new Date().toISOString(),
        }})
        return res.send(result)
      }
      console.log('Saving new user info.....')
      const result = await usersCollection.insertOne(userData)
      res.send(result)
    })

    // get a user's role
    app.get('/user/role/:email',async(req,res)=>{
      const email = req.params.email
      const result = await usersCollection.findOne({email})
      res.send({role:result?.role})
    })


    // users collection


app.get('/users', async (req, res) => {
  const result = await usersCollection.find().toArray();
  res.send(result);
});


app.patch('/users/role/:id', async (req, res) => {
  const { role } = req.body; // admin | librarian
  const id = req.params.id;

  const result = await usersCollection.updateOne(
    { _id: new ObjectId(id) },
    { $set: { role } }
  );

  res.send(result);
});


// Admin: delete a book and its orders
app.delete('/admin/books/:id', async (req, res) => {
  try {
    const bookId = req.params.id;

    // delete book
    const bookResult = await booksCollection.deleteOne({
      _id: new ObjectId(bookId),
    });

    // delete all orders related to this book
    const orderResult = await ordersCollection.deleteMany({
      'book._id': new ObjectId(bookId),
    });

    res.send({
      bookDeleted: bookResult.deletedCount,
      ordersDeleted: orderResult.deletedCount,
    });
  } catch (err) {
    console.error(err);
    res.status(500).send({ error: 'Failed to delete book' });
  }
});








  } catch (error) {
    console.log(error);
  }
}

run();

app.get('/', (req, res) => {
  res.send('Booklet Store Server Running 🚀');
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
