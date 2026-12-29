import type { Db } from "../../lib/db-types";
import type { Result } from "../../lib/result";
import type { RoundRow, RoundStatus } from "./repository";

export type CreateRoundInput = {
  label: string;
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
};

export type UpdateRoundInput = {
  foodRestaurantId: number | null;
  drinkRestaurantId: number | null;
  deadline: Date;
};

export async function listRounds(_db: Db): Promise<RoundRow[]> {
  throw new Error("not implemented");
}

export async function getRound(_db: Db, _id: number): Promise<Result<RoundRow, number>> {
  throw new Error("not implemented");
}

export async function createRound(
  _db: Db,
  _input: CreateRoundInput,
): Promise<Result<RoundRow, number>> {
  throw new Error("not implemented");
}

export async function updateRound(
  _db: Db,
  _id: number,
  _input: UpdateRoundInput,
): Promise<Result<RoundRow, number>> {
  throw new Error("not implemented");
}

export async function deleteRound(_db: Db, _id: number): Promise<Result<RoundRow, number>> {
  throw new Error("not implemented");
}

export async function updateRoundStatus(
  _db: Db,
  _id: number,
  _status: RoundStatus,
): Promise<Result<RoundRow, number>> {
  throw new Error("not implemented");
}
