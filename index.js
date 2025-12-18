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
app.use('/webhook', bodyParser.raw({ type: 'application/json' }));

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

          // 🔥 VERY IMPORTANT
          metadata: {
            orderId: paymentInfo.orderId,
          },

          success_url: `${process.env.CLIENT_DOMAIN}/payment-success`,
          cancel_url: `${process.env.CLIENT_DOMAIN}/books`,
        });

        res.send({ url: session.url });
      } catch (error) {
        console.error(error);
        res.status(500).send({ error: error.message });
      }
    });

    /* ---------------- STRIPE WEBHOOK ---------------- */

    app.post('/webhook', async (req, res) => {
      const sig = req.headers['stripe-signature'];
      let event;

      try {
        event = stripe.webhooks.constructEvent(
          req.body,
          sig,
          process.env.STRIPE_WEBHOOK_SECRET
        );
      } catch (err) {
        console.log('Webhook error:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
      }

      if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        const orderId = session.metadata.orderId;

        if (orderId) {
          await ordersCollection.updateOne(
            { _id: new ObjectId(orderId) },
            {
              $set: {
                status: 'paid',
                paymentStatus: 'paid',
                transactionId: session.payment_intent,
              },
            }
          );
        }
      }

      res.json({ received: true });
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
