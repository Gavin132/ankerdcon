from __future__ import annotations


from pydantic import BaseModel, Field


class MealCategory(BaseModel):
    id: str
    name: str
    sort_order: int = 0
    has_signup: bool = True
    has_cost: bool = True
    has_transport: bool = True
    is_meal: bool = False


class CreateMealCategoryRequest(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    has_signup: bool = True
    has_cost: bool = True
    has_transport: bool = True
    is_meal: bool = False


class UpdateMealCategoryRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    sort_order: int | None = None
    has_signup: bool | None = None
    has_cost: bool | None = None
    has_transport: bool | None = None
    is_meal: bool | None = None
