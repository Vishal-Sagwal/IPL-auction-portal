import { jest } from '@jest/globals'
import request from 'supertest'
import express from 'express'

jest.unstable_mockModule('../db.js', () => ({
  default: { query: jest.fn() },
}))

const authenticate = jest.fn((req, res, next) => next())
const requireAdmin = jest.fn((req, res, next) => next())

jest.unstable_mockModule('../middleware/auth.js', () => ({
  authenticate,
  requireAdmin,
}))

const { default: pool } = await import('../db.js')
const { default: router } = await import('../routes/teams.js')

const app = express()
app.use(express.json())
app.use('/franchise-teams', router)

beforeEach(() => {
  jest.clearAllMocks()
  authenticate.mockImplementation((req, res, next) => next())
  requireAdmin.mockImplementation((req, res, next) => next())
})

// Helper: build a chain of pool.query mock resolutions in order
const mockQueries = (...responses) => {
  for (const r of responses) pool.query.mockResolvedValueOnce(r)
}

describe('POST /franchise-teams (purchase player)', () => {
  const body = { franchise_id: 1, player_id: 10, price: 5000000 }

  it('purchases a player and updates remaining budget', async () => {
    mockQueries(
      { rows: [{ id: 1, name: 'MI' }] },                                 // franchise exists
      { rows: [{ id: 10, name: 'Virat', base_price: 2000000, is_foreign_player: false }] }, // player exists
      { rows: [{ name: 'MI', remaining_budget: 50000000 }] },           // franchise budget
      { rows: [] },                                                      // not already sold
      { rows: [] },                                                      // sold franchise lookup
      { rows: [{ count: 5 }] },                                         // squad count
      { rows: [{ id: 1, franchise_id: 1, player_id: 10, price: 5000000 }] }, // insert
      { rows: [] }                                                      // update budget
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(201)
    expect(res.body.message).toContain('successfully purchased')
    // Last call updates remaining budget to 45,000,000
    const updateCall = pool.query.mock.calls[7]
    expect(updateCall[1][0]).toBe(45000000)
  })

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app)
      .post('/franchise-teams')
      .send({ franchise_id: 1 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Franchise, player and price are required')
  })

  it('returns 404 when franchise does not exist', async () => {
    mockQueries({ rows: [] })

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Franchise does not exists')
  })

  it('returns 404 when player does not exist', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [] }
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Player does not exists')
  })

  it('returns 400 when price is negative', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, base_price: 100 }] }
    )

    const res = await request(app)
      .post('/franchise-teams')
      .send({ ...body, price: -1 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Price can not be negative')
  })

  it('returns 400 when bid price is below base price', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, base_price: 9000000 }] }
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Bid price must be greater than base price')
  })

  it('returns 400 when price exceeds remaining budget', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, base_price: 100, is_foreign_player: false }] },
      { rows: [{ name: 'MI', remaining_budget: 1000 }] }
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Out of budget for this franchise')
  })

  it('returns 400 when player is already sold', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, name: 'Virat', base_price: 100, is_foreign_player: false }] },
      { rows: [{ name: 'MI', remaining_budget: 50000000 }] },
      { rows: [{ id: 1, player_id: 10 }] },                              // already sold
      { rows: [{ franchise_name: 'CSK' }] }                             // sold franchise
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('already purchased by CSK')
  })

  it('returns 400 when squad is full (15)', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, name: 'Virat', base_price: 100, is_foreign_player: false }] },
      { rows: [{ name: 'MI', remaining_budget: 50000000 }] },
      { rows: [] },
      { rows: [] },
      { rows: [{ count: 15 }] }
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('Team squad is already full')
  })

  it('returns 400 when foreign player cap (8) is reached', async () => {
    mockQueries(
      { rows: [{ id: 1 }] },
      { rows: [{ id: 10, name: 'Smith', base_price: 100, is_foreign_player: true }] },
      { rows: [{ name: 'MI', remaining_budget: 50000000 }] },
      { rows: [] },
      { rows: [] },
      { rows: [{ count: 5 }] },
      { rows: [{ count: 8 }] }                                          // foreign count
    )

    const res = await request(app).post('/franchise-teams').send(body)

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('8 foreign players')
  })

  it('calls requireAdmin middleware', async () => {
    mockQueries(
      { rows: [{ id: 1, name: 'MI' }] },
      { rows: [{ id: 10, name: 'Virat', base_price: 100, is_foreign_player: false }] },
      { rows: [{ name: 'MI', remaining_budget: 50000000 }] },
      { rows: [] },
      { rows: [] },
      { rows: [{ count: 0 }] },
      { rows: [{ id: 1 }] },
      { rows: [] }
    )

    await request(app).post('/franchise-teams').send(body)

    expect(requireAdmin).toHaveBeenCalled()
  })
})

describe('GET /franchise-teams (grouped by franchise)', () => {
  it('groups players by franchise', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [
        { franchise_id: 1, franchise_name: 'MI', franchise_owner: 'Ambani', franchise_coach: 'Mahela',
          player_id: 10, player_name: 'Virat', role: 'Batsman', team: 'India',
          matches: 100, runs: 5000, wickets: 10, price: 5000000, base_price: 2000000 },
        { franchise_id: 1, franchise_name: 'MI', franchise_owner: 'Ambani', franchise_coach: 'Mahela',
          player_id: 11, player_name: 'Bumrah', role: 'Bowler', team: 'India',
          matches: 80, runs: 50, wickets: 150, price: 4000000, base_price: 2000000 },
        { franchise_id: 2, franchise_name: 'CSK', franchise_owner: 'India Cements', franchise_coach: 'Dhoni',
          player_id: 12, player_name: 'Dhoni', role: 'WK', team: 'India',
          matches: 200, runs: 5000, wickets: 0, price: 3000000, base_price: 2000000 },
      ],
    })

    const res = await request(app).get('/franchise-teams')

    expect(res.status).toBe(200)
    expect(res.body.teams).toHaveLength(2)
    expect(res.body.teams[0].franchise_name).toBe('MI')
    expect(res.body.teams[0].players).toHaveLength(2)
    expect(res.body.teams[1].franchise_name).toBe('CSK')
  })

  it('returns 500 when the query throws', async () => {
    pool.query.mockRejectedValueOnce(new Error('DB down'))

    const res = await request(app).get('/franchise-teams')

    expect(res.status).toBe(500)
    expect(res.body.message).toBe('server error')
  })
})

describe('GET /franchise-teams/:id', () => {
  it('returns the team for a valid franchise', async () => {
    mockQueries(
      { rowCount: 1, rows: [{ id: 1, name: 'MI' }] },
      { rows: [{ id: 1, player_name: 'Virat', price: 5000000 }] }
    )

    const res = await request(app).get('/franchise-teams/1')

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('MI team fetched successfully')
    expect(res.body.team).toHaveLength(1)
  })

  it('returns 404 when franchise does not exist', async () => {
    mockQueries({ rowCount: 0, rows: [] })

    const res = await request(app).get('/franchise-teams/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('This Franchise does not exists')
  })
})

describe('PATCH /franchise-teams/:id', () => {
  const existingRow = {
    price: '5000000',
    is_active: false,
    price_locked: false,
    franchise_id: 1,
    remaining_budget: '45000000',
    franchise_id_ref: 1,
    base_price: '2000000',
    player_id: 10,
    is_foreign_player: false,
  }

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).patch('/franchise-teams/abc').send({ price: 100 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('must send the id')
  })

  it('returns 404 when the record does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })

    const res = await request(app).patch('/franchise-teams/999').send({ price: 100 })

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Data does not exists for this player')
  })

  it('returns 400 when no updatable fields are provided', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 1, rows: [existingRow] })

    const res = await request(app).patch('/franchise-teams/1').send({})

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('At least one field')
  })

  it('updates price and recalculates budget on the same franchise', async () => {
    mockQueries(
      { rowCount: 1, rows: [existingRow] },            // existing data
      { rows: [{ id: 1, price: 6000000 }] }           // update result
    )

    const res = await request(app).patch('/franchise-teams/1').send({ price: 6000000 })

    expect(res.status).toBe(200)
    expect(res.body.message).toBe('Data updated successfully')
    // Budget update: 45,000,000 + 5,000,000 - 6,000,000 = 44,000,000
    const budgetCall = pool.query.mock.calls[2]
    expect(budgetCall[1][0]).toBe(44000000)
  })

  it('returns 400 when new price is below base price', async () => {
    mockQueries({ rowCount: 1, rows: [existingRow] })

    const res = await request(app).patch('/franchise-teams/1').send({ price: 1000 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Bid price must be greater than base price')
  })

  it('returns 400 when price is negative', async () => {
    mockQueries({ rowCount: 1, rows: [existingRow] })

    const res = await request(app).patch('/franchise-teams/1').send({ price: -5 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('price can not be negative')
  })

  it('returns 400 when price exceeds budget on same franchise', async () => {
    mockQueries({ rowCount: 1, rows: [existingRow] })

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ price: 60000000 })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Out of budget for this franchise')
  })

  it('rejects invalid franchise_id', async () => {
    mockQueries({ rowCount: 1, rows: [existingRow] })

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ franchise_id: 'abc' })

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Invalid franchise_id')
  })

  it('returns 404 when target franchise does not exist', async () => {
    mockQueries(
      { rowCount: 1, rows: [existingRow] },
      { rowCount: 0, rows: [] }
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ franchise_id: 999 })

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Franchise does not exist')
  })

  it('blocks franchise change when target squad is full', async () => {
    mockQueries(
      { rowCount: 1, rows: [existingRow] },
      { rowCount: 1, rows: [{ id: 2, remaining_budget: 50000000 }] }, // target franchise
      { rows: [{ count: 15 }] }                                        // squad count
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ franchise_id: 2 })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('Team squad is already full')
  })

  it('blocks foreign player move when target has 8 foreign players', async () => {
    const foreignRow = { ...existingRow, is_foreign_player: true }
    mockQueries(
      { rowCount: 1, rows: [foreignRow] },
      { rowCount: 1, rows: [{ id: 2, remaining_budget: 50000000 }] },
      { rows: [{ count: 5 }] },       // squad count
      { rows: [{ count: 8 }] }        // foreign squad count
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ franchise_id: 2 })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('8 foreign players')
  })

  it('blocks activating a player when playing XI is full (11)', async () => {
    mockQueries(
      { rowCount: 1, rows: [existingRow] },
      { rows: [{ count: 11 }] }   // active count
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ is_active: true })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('Only 11 players can be active')
  })

  it('blocks activating a foreign player when 4 foreign are already active', async () => {
    const foreignRow = { ...existingRow, is_foreign_player: true }
    mockQueries(
      { rowCount: 1, rows: [foreignRow] },
      { rows: [{ count: 5 }] },   // active count (not full)
      { rows: [{ count: 4 }] }    // foreign active count
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ is_active: true })

    expect(res.status).toBe(400)
    expect(res.body.message).toContain('Only 4 foreign players')
  })

  it('moves player to another franchise and rebalances budgets', async () => {
    mockQueries(
      { rowCount: 1, rows: [existingRow] },
      { rowCount: 1, rows: [{ id: 2, remaining_budget: 50000000 }] }, // target franchise
      { rows: [{ count: 5 }] },        // squad count
      { rows: [{ remaining_budget: 50000000 }] }, // target budget re-check
      { rows: [{ id: 1, franchise_id: 2 }] },      // update result
      { rows: [] },                                  // refund old franchise
      { rows: [] }                                   // charge new franchise
    )

    const res = await request(app)
      .patch('/franchise-teams/1')
      .send({ franchise_id: 2 })

    expect(res.status).toBe(200)
    // Refund: old franchise gets currentPrice back
    const refundCall = pool.query.mock.calls[5]
    expect(refundCall[1][0]).toBe(5000000)
    // Charge: new franchise pays newPrice (unchanged = 5,000,000)
    const chargeCall = pool.query.mock.calls[6]
    expect(chargeCall[1][0]).toBe(5000000)
  })
})

describe('DELETE /franchise-teams/:id (release player)', () => {
  it('releases a player and refunds the franchise', async () => {
    mockQueries(
      { rowCount: 1, rows: [{ price: '5000000', franchise_id: 1, franchise_name: 'MI' }] },
      { rows: [] },  // delete
      { rows: [] }   // refund
    )

    const res = await request(app).delete('/franchise-teams/1')

    expect(res.status).toBe(200)
    expect(res.body.message).toContain('released from MI franchise successfully')
    const refundCall = pool.query.mock.calls[2]
    expect(refundCall[1][0]).toBe(5000000)
    expect(refundCall[1][1]).toBe(1)
  })

  it('returns 400 when id is invalid', async () => {
    const res = await request(app).delete('/franchise-teams/abc')

    expect(res.status).toBe(400)
    expect(res.body.message).toBe('Id is must here')
  })

  it('returns 404 when record does not exist', async () => {
    mockQueries({ rowCount: 0, rows: [] })

    const res = await request(app).delete('/franchise-teams/999')

    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Record not found')
  })
})